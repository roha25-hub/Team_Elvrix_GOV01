import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Landmark,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { Entrance } from "@/components/Feedback";
import { authApi, type OtpChallenge, type OtpRequest } from "@/services/http";
import { homeFor, useSession } from "@/hooks/useSession";
import "@/styles/auth.css";

type Mode = "login" | "register";

/** Only same-site paths are allowed after sign-in (no open redirects). */
function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//")
    ? value
    : null;
}

const groupAadhaar = (value: string) =>
  value
    .replace(/\D/g, "")
    .slice(0, 12)
    .replace(/(\d{4})(?=\d)/g, "$1 ");

export function Auth({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const client = useQueryClient();
  const { data: user } = useSession();
  const next = safeNext(params.get("next"));
  const [request, setRequest] = useState<OtpRequest>();
  const [challenge, setChallenge] = useState<OtpChallenge>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const codeField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user) navigate(next ?? homeFor(user), { replace: true });
  }, [user, next, navigate]);
  useEffect(() => {
    if (challenge) codeField.current?.focus();
  }, [challenge]);

  async function send(input: OtpRequest) {
    setBusy(true);
    setError("");
    try {
      setChallenge(await authApi.requestOtp(input));
      setRequest(input);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the code.");
    } finally {
      setBusy(false);
    }
  }

  function submitDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const phone = String(form.get("phone") ?? "").trim();
    if (mode === "login") return void send({ purpose: "login", phone });
    const name = String(form.get("name") ?? "").trim();
    const aadhaar = String(form.get("aadhaar") ?? "").replace(/\s/g, "");
    if (aadhaar.length !== 12) {
      setError("Aadhaar must have 12 digits.");
      return;
    }
    void send({
      purpose: "register",
      phone,
      name,
      aadhaar,
      email: String(form.get("email") ?? "").trim(),
      consent: form.has("consent"),
    });
  }

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !challenge) return;
    const code = String(new FormData(e.currentTarget).get("code") ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const signedIn = await authApi.verifyOtp(challenge.challengeId, code);
      client.setQueryData(["session"], signedIn);
      client.removeQueries({ queryKey: ["grievances"] });
      navigate(next ?? homeFor(signedIn), { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Verification failed.");
      setBusy(false);
    }
  }

  const register = mode === "register";
  return (
    <Entrance>
      <section className="report auth">
        <div className="report-intro">
          <Link to="/">
            <ArrowLeft size={16} />
            Home
          </Link>
          <h1>{register ? "Create your account" : "Sign in"}</h1>
          <p>
            {register
              ? "Register once with your mobile number to report issues, follow progress and dispute unfinished repairs."
              : "Citizens and government staff sign in with their mobile number and a one-time code."}
          </p>
          <div className="report-guide">
            <h2>How your details are protected</h2>
            <div>
              <Smartphone />
              <span>
                <strong>One-time code</strong>A 6-digit code is emailed to you.
                It works once and expires in 5 minutes.
              </span>
            </div>
            {register && (
              <div>
                <ShieldCheck />
                <span>
                  <strong>Aadhaar is never stored in full</strong>We check the
                  number is valid and keep only a one-way fingerprint and the
                  last 4 digits, to stop duplicate accounts.
                </span>
              </div>
            )}
            <div>
              <Landmark />
              <span>
                <strong>Government staff</strong>Staff accounts are created by
                an administrator. Sign in with your registered mobile number.
              </span>
            </div>
          </div>
        </div>

        {!challenge ? (
          <form
            className="card"
            onSubmit={submitDetails}
            onInput={() => setError("")}
          >
            <div className="form-head">
              <h2>{register ? "Your details" : "Mobile number"}</h2>
              <p>All fields are required.</p>
            </div>
            {register && (
              <label>
                Full name
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="name"
                  placeholder="As on your Aadhaar card"
                />
              </label>
            )}
            <label>
              Mobile number
              <span className="auth-phone">
                <span aria-hidden>+91</span>
                <input
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  autoComplete="tel-national"
                  pattern="[6-9][0-9]{9}"
                  maxLength={10}
                  title="10-digit mobile number starting with 6, 7, 8 or 9"
                  placeholder="98765 43210"
                  aria-describedby="phone-help"
                />
              </span>
            </label>
            <small id="phone-help">
              {register
                ? "Your mobile number is your account ID."
                : "We send a one-time code to the email linked to this number."}
            </small>
            {register && (
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={120}
                  autoComplete="email"
                  placeholder="you@example.com"
                  aria-describedby="email-help"
                />
                <small id="email-help">
                  Your one-time sign-in codes are sent here. Free, no SMS
                  charges.
                </small>
              </label>
            )}
            {register && (
              <>
                <label>
                  Aadhaar number
                  <input
                    name="aadhaar"
                    inputMode="numeric"
                    required
                    autoComplete="off"
                    maxLength={14}
                    placeholder="XXXX XXXX XXXX"
                    onInput={(e) =>
                      (e.currentTarget.value = groupAadhaar(
                        e.currentTarget.value,
                      ))
                    }
                  />
                </label>
                <label className="auth-consent">
                  <input type="checkbox" name="consent" required />
                  <span>
                    I consent to CivicResolve verifying my mobile number and
                    keeping a one-way fingerprint and the last 4 digits of my
                    Aadhaar to prevent duplicate accounts. The full number is
                    never stored. See the{" "}
                    <Link to="/privacy" target="_blank">
                      privacy notice
                    </Link>
                    .
                  </span>
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="action" disabled={busy}>
              {busy ? "Sending code…" : "Send verification code"}
              <ArrowRight size={18} />
            </button>
            <p className="auth-switch">
              {register ? (
                <>
                  Already registered?{" "}
                  <Link
                    to={
                      "/login" +
                      (next ? "?next=" + encodeURIComponent(next) : "")
                    }
                  >
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  New citizen?{" "}
                  <Link
                    to={
                      "/register" +
                      (next ? "?next=" + encodeURIComponent(next) : "")
                    }
                  >
                    Create an account
                  </Link>
                </>
              )}
            </p>
          </form>
        ) : (
          <form className="card" onSubmit={verify} onInput={() => setError("")}>
            <div className="form-head">
              <h2>
                <KeyRound size={20} /> Enter the code
              </h2>
              <p>
                {challenge.channel === "email"
                  ? "We emailed a 6-digit code to " +
                    challenge.sentTo +
                    ". Check your inbox (and spam folder)."
                  : "Sent to " +
                    (challenge.sentTo ?? challenge.phone) +
                    "."}{" "}
                It expires in 5 minutes.
              </p>
            </div>
            {challenge.devCode && (
              <p className="auth-dev" role="status">
                Development mode: no SMS is sent. Your code is{" "}
                <strong>{challenge.devCode}</strong>
              </p>
            )}
            {challenge.devNote && (
              <p className="auth-dev" role="status">
                {challenge.devNote}
              </p>
            )}
            <label>
              6-digit code
              <input
                ref={codeField}
                name="code"
                className="auth-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="action" disabled={busy}>
              {busy
                ? "Verifying…"
                : register
                  ? "Verify and create account"
                  : "Verify and sign in"}
              <ArrowRight size={18} />
            </button>
            <p className="auth-switch">
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={() => request && void send(request)}
              >
                Send a new code
              </button>
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={() => {
                  setChallenge(undefined);
                  setError("");
                }}
              >
                Change details
              </button>
            </p>
          </form>
        )}
      </section>
    </Entrance>
  );
}
