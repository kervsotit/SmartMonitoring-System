$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$backendEnvPath = Join-Path $repoRoot "backend\.env"
$pythonPath = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"

if (-not (Test-Path -LiteralPath $backendEnvPath)) {
    throw "Missing backend/.env. Configure the Laravel environment first."
}
if (-not (Test-Path -LiteralPath $pythonPath)) {
    throw "Forecast dependencies are not installed. Run: python -m venv forecast_service/.venv; forecast_service/.venv/Scripts/python.exe -m pip install -r forecast_service/requirements.txt"
}

$keyLine = Get-Content -LiteralPath $backendEnvPath | Where-Object { $_ -match '^\s*DARTS_FORECAST_API_KEY\s*=' } | Select-Object -Last 1
if (-not $keyLine) {
    throw "DARTS_FORECAST_API_KEY is missing from backend/.env."
}
$forecastKey = ($keyLine -split '=', 2)[1].Trim()
if ($forecastKey.Length -ge 2 -and (($forecastKey[0] -eq '"' -and $forecastKey[-1] -eq '"') -or ($forecastKey[0] -eq "'" -and $forecastKey[-1] -eq "'"))) {
    $forecastKey = $forecastKey.Substring(1, $forecastKey.Length - 2)
}
if ([string]::IsNullOrWhiteSpace($forecastKey)) {
    throw "Set DARTS_FORECAST_API_KEY in backend/.env before starting the forecast service."
}

$env:FORECAST_API_KEY = $forecastKey
Push-Location $PSScriptRoot
try {
    & $pythonPath -m uvicorn main:app --host 127.0.0.1 --port 8010
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
} finally {
    Pop-Location
    Remove-Item Env:FORECAST_API_KEY -ErrorAction SilentlyContinue
}
