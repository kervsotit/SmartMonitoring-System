import "./design.css";
import Button from "../components/ui/Buttons.jsx";
import ThemeToggle from "../components/ui/ThemeToggle.jsx";
import { useRef, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../hooks/useAuth.js";

function Leftlog() {
  return (
    <div className="left-container">
      <div className="Logo">
        <h2>SmartSales</h2>
      </div>
      <h1>
        See what sold. <br></br>Know what is next.
      </h1>
      <p>
        Track sales and inventory, and see forecasts based on your store's sales history.
      </p>
    </div>
  );
}

function Rightlog() {
  const { login, message } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submitting = useRef(false);
  const emailInput = useRef(null);
  const passwordInput = useRef(null);

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current) return;

    const validation = {};
    if (!email.trim()) validation.email = "Enter your email address.";
    else if (!emailInput.current.validity.valid)
      validation.email = "Enter a valid email address.";
    if (!password) validation.password = "Enter your password.";
    setErrors(validation);
    setError("");
    if (Object.keys(validation).length) {
      (validation.email ? emailInput : passwordInput).current.focus();
      return;
    }

    submitting.current = true;
    setLoading(true);
    try {
      await login(email.trim(), password);
    } catch (failure) {
      if (failure.status === 422) {
        setErrors(
          Object.fromEntries(
            Object.entries(failure.errors).map(([field, messages]) => [
              field,
              [].concat(messages).join(" "),
            ]),
          ),
        );
        setError("Please check the highlighted fields.");
      } else if (failure.status === 401) {
        setError("The email or password is incorrect. Please try again.");
      } else if (failure.status === 429) {
        const seconds = Number(failure.retryAfter);
        setError(
          Number.isFinite(seconds) && seconds > 0
            ? `Too many sign-in attempts. Try again in ${Math.ceil(seconds)} seconds.`
            : "Too many sign-in attempts. Please wait a minute and try again.",
        );
      } else if (failure.status >= 500) {
        setError(
          "SmartSales is temporarily unavailable. Please try again shortly.",
        );
      } else {
        setError(failure.message || "Unable to sign in. Please try again.");
      }
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="right-container">
      <div className="login-header">
        <ThemeToggle />
        <h1>Sign in</h1>
        <p>BrightCorner Market</p>
      </div>
      <form onSubmit={handleSubmit} noValidate aria-busy={loading}>
        {message && (
          <p className="auth-message" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <label htmlFor="email">Email</label>
        <input
          ref={emailInput}
          type="email"
          id="email"
          name="email"
          placeholder="Email"
          autoComplete="username"
          required
          maxLength={255}
          value={email}
          disabled={loading}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "email-error" : undefined}
          onChange={(event) => {
            setEmail(event.target.value);
            setErrors((previous) => ({ ...previous, email: "" }));
            setError("");
          }}
        />
        {errors.email && (
          <p id="email-error" className="field-error">
            {errors.email}
          </p>
        )}
        <label htmlFor="password">Password</label>
        <div className="password-input-wrap">
          <input
            ref={passwordInput}
            type={showPassword ? "text" : "password"}
            id="password"
            name="password"
            placeholder="Password"
            autoComplete="current-password"
            required
            value={password}
            disabled={loading}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? "password-error" : undefined}
            onChange={(event) => {
              setPassword(event.target.value);
              setErrors((previous) => ({ ...previous, password: "" }));
              setError("");
            }}
          />
          <button
            className="password-visibility-toggle"
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            disabled={loading}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        {errors.password && (
          <p id="password-error" className="field-error">
            {errors.password}
          </p>
        )}
        <Button
          type="submit"
          className="reg-btn"
          text={loading ? "Signing in…" : "Sign in"}
          color="#2563EB"
          disabled={loading}
        />
      </form>
    </div>
  );
}

export default function Login() {
  const { user } = useAuth();
  const location = useLocation();
  const from = location.state?.from;
  // Only restore local admin destinations; never navigate to a supplied external URL.
  const destination =
    typeof from === "string" &&
    /^\/admin(?:[/?#]|$)/.test(from) &&
    !from.includes("\\")
      ? from
      : "/admin";
  if (user) return <Navigate to={destination} replace />;

  return (
    <div className="login-page">
      <div className="login-panel">
        <Leftlog />
        <Rightlog />
      </div>
    </div>
  );
}
