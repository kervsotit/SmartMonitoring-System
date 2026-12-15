from __future__ import annotations

import os
import secrets
from datetime import date, timedelta
from typing import Literal

import pandas as pd
from darts import TimeSeries
from darts.models import ExponentialSmoothing
from darts.utils.utils import ModelMode, SeasonalityMode
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

app = FastAPI(title="SmartSales Forecast Service", version="0.1.0")
cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "FORECAST_CORS_ORIGINS",
        "https://smartsales-teal.vercel.app,http://localhost:5173,http://127.0.0.1:5173,https://smartsales-1-tep2.onrender.com",
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-Forecast-Token"],
)


class DailySales(BaseModel):
    date: date
    sales: float = Field(ge=0, allow_inf_nan=False)


class ForecastRequest(BaseModel):
    history: list[DailySales] = Field(min_length=1, max_length=730)
    horizon: Literal[7, 30, 90] = 30


def build_model() -> ExponentialSmoothing:
    return ExponentialSmoothing(
        trend=ModelMode.ADDITIVE,
        damped=True,
        seasonal=SeasonalityMode.ADDITIVE,
        seasonal_periods=7,
    )


def to_series(history: list[DailySales]) -> TimeSeries:
    frame = pd.DataFrame(
        {"date": pd.to_datetime([item.date for item in history]), "sales": [item.sales for item in history]}
    ).sort_values("date")
    if frame["date"].duplicated().any():
        raise HTTPException(status_code=422, detail="Sales history contains duplicate dates.")

    expected_dates = pd.date_range(frame["date"].iloc[0], frame["date"].iloc[-1], freq="D")
    frame = frame.set_index("date").reindex(expected_dates, fill_value=0).rename_axis("date").reset_index()
    return TimeSeries.from_dataframe(frame, time_col="date", value_cols="sales", freq="D")


def accuracy_from_holdout(series: TimeSeries) -> float | None:
    validation_size = 14
    if len(series) < 42:
        return None
    train = series[:-validation_size]
    actual = series[-validation_size:]
    model = build_model()
    model.fit(train)
    predicted = model.predict(validation_size)
    actual_values = actual.values(copy=False).reshape(-1)
    # Sales cannot be negative. Score the same non-negative predictions that
    # the forecast endpoint exposes to callers.
    predicted_values = [
        max(0.0, float(value)) for value in predicted.values(copy=False).reshape(-1)
    ]
    denominator = float(abs(actual_values).sum())
    if denominator == 0:
        return None
    weighted_absolute_percentage_error = float(abs(actual_values - predicted_values).sum()) / denominator
    return round(max(0.0, min(100.0, (1 - weighted_absolute_percentage_error) * 100)), 1)


def weekly_baseline(values: list[float], horizon: int) -> list[float]:
    """Repeat the latest observed week when there is too little data to fit a model."""
    if len(values) >= 7:
        pattern = values[-7:]
    else:
        average = sum(values) / len(values) if values else 0.0
        pattern = [average] * 7
    return [max(0.0, float(pattern[index % 7])) for index in range(horizon)]


def weekly_baseline_accuracy(series: TimeSeries) -> float | None:
    values = [float(value) for value in series.values(copy=False).reshape(-1)]
    if len(values) < 21:
        return None
    train = values[:-14]
    actual = values[-14:]
    predicted = weekly_baseline(train, 14)
    denominator = sum(abs(value) for value in actual)
    if denominator == 0:
        return None
    error = sum(abs(expected - observed) for expected, observed in zip(actual, predicted)) / denominator
    return round(max(0.0, min(100.0, (1 - error) * 100)), 1)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/forecast")
def forecast(
    request: ForecastRequest,
    x_forecast_token: str | None = Header(default=None),
) -> dict[str, object]:
    expected_token = os.getenv("FORECAST_API_KEY", "")
    if not expected_token or not x_forecast_token or not secrets.compare_digest(x_forecast_token, expected_token):
        raise HTTPException(status_code=401, detail="Unauthorized forecast request.")

    ordered_history = sorted(request.history, key=lambda item: item.date)
    series = to_series(ordered_history)
    values = [float(value) for value in series.values(copy=False).reshape(-1)]
    active_days = sum(value > 0 for value in values)
    limited_history = len(series) < 42 or active_days < 14

    if limited_history:
        forecast_values = weekly_baseline(values, request.horizon)
        accuracy = weekly_baseline_accuracy(series)
        model_name = "Weekly baseline (limited sales history)"
        accuracy_method = "14-day weekly baseline holdout" if accuracy is not None else "Not enough history to measure accuracy"
    else:
        accuracy = accuracy_from_holdout(series)
        model = build_model()
        model.fit(series)
        forecast_values = [float(value) for value in model.predict(request.horizon).values(copy=False).reshape(-1)]
        model_name = "Darts ExponentialSmoothing (additive trend, damped, weekly seasonality)"
        accuracy_method = "14-day historical holdout weighted absolute percentage accuracy"

    last_date = ordered_history[-1].date
    forecast_points = [
        {"date": (last_date + timedelta(days=index + 1)).isoformat(), "sales": round(max(0.0, value), 2)}
        for index, value in enumerate(forecast_values)
    ]
    forecast_total = sum(point["sales"] for point in forecast_points)
    comparison_size = request.horizon
    comparison_total = sum(values[-comparison_size:])
    growth = (
        (forecast_total - comparison_total) / comparison_total * 100
        if comparison_total and len(values) >= comparison_size
        else None
    )

    return {
        "data": {
            "horizon": request.horizon,
            "forecast": forecast_points,
            "forecasted_sales": round(forecast_total, 2),
            "growth_percentage": round(growth, 1) if growth is not None else None,
            "accuracy_percentage": accuracy,
            "accuracy_method": accuracy_method,
            "model": model_name,
            "history_status": "limited" if limited_history else "sufficient",
            "history_days": len(series),
            "active_days": active_days,
        }
    }
