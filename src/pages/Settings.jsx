import Skeleton from "../components/ui/Skeleton.jsx";
import { useEffect, useState } from "react";
import { getSettings, saveSettings } from "../services/api.js";
import { updateAuthUser } from "../services/auth.js";
import { useAuth } from "../hooks/useAuth.js";
import "./settings.css";

const defaultSettings = (user) => ({
  business: {
    name: "BrightCorner Market",
    type: "Grocery & general retail",
    street_address: "128 Main Street",
    city: "Portland, OR 97204",
    phone: "(503) 555-0148",
  },
  account: {
    id: user?.id,
    name: user?.name || "",
    email: user?.email || "",
    role: "Owner",
    current_password: "",
    new_password: "",
    new_password_confirmation: "",
  },
  notifications: {
    daily_sales_summary: true,
    low_stock_alerts: true,
    weekly_forecast_summary: true,
    monthly_report_ready: false,
  },
  preferences: {
    currency: "USD",
    date_format: "MMM d, yyyy",
    week_starts_on: "monday",
  },
});

function mergeSettings(saved, fallback) {
  return {
    business: { ...fallback.business, ...saved.business },
    account: { ...fallback.account, ...saved.account },
    notifications: { ...fallback.notifications, ...saved.notifications },
    preferences: { ...fallback.preferences, ...saved.preferences },
  };
}

function TextField({
  label,
  value,
  onChange,
  type = "text",
  readOnly = false,
  autoComplete,
}) {
  return (
    <label className="settings-field">
      <span>{label}</span>
      <input
        type={type}
        value={value ?? ""}
        onChange={onChange}
        readOnly={readOnly}
        autoComplete={autoComplete}
      />
    </label>
  );
}

const notificationOptions = [
  {
    key: "daily_sales_summary",
    title: "Daily sales summary",
    description: "Email a short recap of yesterday's sales each morning.",
  },
  {
    key: "low_stock_alerts",
    title: "Low stock alerts",
    description: "Notify when a product reaches low or out of stock.",
  },
  {
    key: "weekly_forecast_summary",
    title: "Weekly forecast summary",
    description: "Send the next-week sales outlook every Monday.",
  },
  {
    key: "monthly_report_ready",
    title: "Monthly report ready",
    description: "Notify when the monthly sales report is ready to export.",
  },
];

function formatExample(dateFormat) {
  const example = new Date(2026, 8, 27);
  if (dateFormat === "d MMM yyyy") {
    return example.toLocaleDateString("en-PH", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }
  if (dateFormat === "yyyy-MM-dd") return "2026-09-27";
  return example.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function Settings() {
  const { user } = useAuth();
  const fallback = defaultSettings(user);
  const [form, setForm] = useState(fallback);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function loadSettings() {
      setLoading(true);
      setError("");
      try {
        const saved = await getSettings(controller.signal);
        if (!controller.signal.aborted)
          setForm(mergeSettings(saved, defaultSettings(user)));
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err.message || "Unable to load settings.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    loadSettings();
    return () => controller.abort();
  }, [user]);

  function updateField(group, key, value) {
    setForm((current) => ({
      ...current,
      [group]: { ...current[group], [key]: value },
    }));
    setError("");
    setNotice("");
  }

  async function handleSave(event) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (
      form.account.new_password &&
      form.account.new_password !== form.account.new_password_confirmation
    ) {
      setError("The new password and confirmation do not match.");
      return;
    }
    if (form.account.new_password && !form.account.current_password) {
      setError("Enter your current password to set a new password.");
      return;
    }

    setSaving(true);
    try {
      const saved = await saveSettings(form);
      const nextForm = mergeSettings(saved, defaultSettings(user));
      setForm(nextForm);
      updateAuthUser(saved.account);
      setNotice("Settings saved successfully.");
    } catch (err) {
      setError(err.message || "Unable to save settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="settings-page">
      <form className="settings-form" onSubmit={handleSave}>
        <header className="settings-heading">
          <div>
            <h1>Settings</h1>
            <p>
              Store profile, account, notifications, and how dates and currency
              appear.
            </p>
          </div>
          <button
            className="settings-save"
            type="submit"
            disabled={loading || saving}
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
        </header>

        {error && (
          <p className="settings-message settings-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="settings-message settings-success" role="status">
            {notice}
          </p>
        )}
        {loading && (
          <p className="settings-loading" role="status">
            <Skeleton variant="rows">Loading settings...</Skeleton>
          </p>
        )}

        <section
          className="settings-card"
          aria-labelledby="settings-business-title"
        >
          <h2 id="settings-business-title">Business information</h2>
          <div className="settings-fields settings-business-fields">
            <TextField
              label="Business name"
              value={form.business.name}
              onChange={(event) =>
                updateField("business", "name", event.target.value)
              }
            />
            <TextField
              label="Business type"
              value={form.business.type}
              onChange={(event) =>
                updateField("business", "type", event.target.value)
              }
            />
            <TextField
              label="Street address"
              value={form.business.street_address}
              onChange={(event) =>
                updateField("business", "street_address", event.target.value)
              }
            />
            <TextField
              label="City"
              value={form.business.city}
              onChange={(event) =>
                updateField("business", "city", event.target.value)
              }
            />
            <TextField
              label="Phone"
              value={form.business.phone}
              onChange={(event) =>
                updateField("business", "phone", event.target.value)
              }
            />
          </div>
        </section>

        <section
          className="settings-card"
          aria-labelledby="settings-account-title"
        >
          <h2 id="settings-account-title">Account settings</h2>
          <div className="settings-fields settings-account-fields">
            <TextField
              label="Full name"
              value={form.account.name}
              onChange={(event) =>
                updateField("account", "name", event.target.value)
              }
              autoComplete="name"
            />
            <TextField
              label="Email"
              type="email"
              value={form.account.email}
              onChange={(event) =>
                updateField("account", "email", event.target.value)
              }
              autoComplete="email"
            />
            <TextField label="Role" value={form.account.role} readOnly />
            {form.account.new_password && (
              <TextField
                label="Current password"
                type="password"
                value={form.account.current_password}
                onChange={(event) =>
                  updateField("account", "current_password", event.target.value)
                }
                autoComplete="current-password"
              />
            )}
            <TextField
              label="New password"
              type="password"
              value={form.account.new_password}
              onChange={(event) =>
                updateField("account", "new_password", event.target.value)
              }
              autoComplete="new-password"
            />
            <TextField
              label="Confirm password"
              type="password"
              value={form.account.new_password_confirmation}
              onChange={(event) =>
                updateField(
                  "account",
                  "new_password_confirmation",
                  event.target.value,
                )
              }
              autoComplete="new-password"
            />
          </div>
          <p className="settings-hint">
            Changing your password requires your current password.
          </p>
        </section>

        <section
          className="settings-card"
          aria-labelledby="settings-notifications-title"
        >
          <h2 id="settings-notifications-title">Notification settings</h2>
          <div className="settings-notifications">
            {notificationOptions.map((option) => (
              <div className="settings-notification-row" key={option.key}>
                <div>
                  <strong>{option.title}</strong>
                  <p>{option.description}</p>
                </div>
                <button
                  className={`settings-switch${form.notifications[option.key] ? " is-on" : ""}`}
                  type="button"
                  role="switch"
                  aria-checked={Boolean(form.notifications[option.key])}
                  aria-label={option.title}
                  onClick={() =>
                    updateField(
                      "notifications",
                      option.key,
                      !form.notifications[option.key],
                    )
                  }
                >
                  <span />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section
          className="settings-card"
          aria-labelledby="settings-preferences-title"
        >
          <h2 id="settings-preferences-title">System preferences</h2>
          <div className="settings-fields settings-preference-fields">
            <label className="settings-field">
              <span>Currency</span>
              <select
                value={form.preferences.currency}
                onChange={(event) =>
                  updateField("preferences", "currency", event.target.value)
                }
              >
                <option value="USD">USD - US dollar</option>
                <option value="PHP">PHP - Philippine peso</option>
                <option value="EUR">EUR - Euro</option>
              </select>
            </label>
            <label className="settings-field">
              <span>Date format</span>
              <select
                value={form.preferences.date_format}
                onChange={(event) =>
                  updateField("preferences", "date_format", event.target.value)
                }
              >
                <option value="MMM d, yyyy">Sep 27, 2026</option>
                <option value="d MMM yyyy">27 Sep 2026</option>
                <option value="yyyy-MM-dd">2026-09-27</option>
              </select>
            </label>
            <label className="settings-field">
              <span>Week starts on</span>
              <select
                value={form.preferences.week_starts_on}
                onChange={(event) =>
                  updateField(
                    "preferences",
                    "week_starts_on",
                    event.target.value,
                  )
                }
              >
                <option value="monday">Monday</option>
                <option value="sunday">Sunday</option>
              </select>
            </label>
          </div>
          <p className="settings-hint">
            Example: {formatExample(form.preferences.date_format)}
          </p>
        </section>
      </form>
    </div>
  );
}
