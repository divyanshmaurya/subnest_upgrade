import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Wordmark } from "../components/Header";
import { Button, cx } from "../components/ui";
import { nameFromSession, useWorkspace } from "../state/Workspace";
import { authRedirect, googleSignInEnabled, supabase } from "../lib/supabase";

// Accounts: sign in or create one with email + password, an emailed sign-in link, or Google.
// Also the screens around it: reset password, first-run workspace setup, load errors.

type Mode = "signin" | "signup" | "link" | "forgot";

const inputCls =
  "h-11 w-full rounded-lg border border-slate-300 bg-white px-3.5 text-[14.5px] outline-none focus:border-ink-500 focus:ring-2 focus:ring-ink-100 disabled:bg-slate-50";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px] font-semibold text-slate-700">
        {label}
        {hint && (
          <span className="text-[12px] font-normal text-slate-500">{hint}</span>
        )}
      </span>
      {children}
    </label>
  );
}

function Alert({
  tone,
  children,
}: {
  tone: "error" | "ok";
  children: ReactNode;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "rounded-lg px-3 py-2 text-[13px] ring-1",
        tone === "error"
          ? "bg-rose-50 text-rose-800 ring-rose-200"
          : "bg-emerald-50 text-emerald-900 ring-emerald-200",
      )}
    >
      {children}
    </p>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

/** The two-column frame shared by every screen before the workspace. */
function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-slate-50 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 [background-image:linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] [background-size:56px_56px]" />
        <a href="/" className="relative" aria-label="SubNest home">
          <Wordmark tone="onDark" />
        </a>
        <div className="relative mt-auto max-w-[440px]">
          <p className="text-[12px] font-bold tracking-[0.16em] text-brass-300 uppercase">
            AI for commercial real estate
          </p>
          <h1 className="mt-4 font-serif text-[40px] leading-[1.06] font-medium tracking-[-0.02em]">
            Every number in the deal, traced to its source.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-200">
            Source deals from the market, underwrite offering memos with every
            figure checked, and take them through investment committee with a
            full audit trail.
          </p>
        </div>
      </aside>
      <main className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[420px]">
          <a
            href="/"
            className="mb-8 inline-block lg:hidden"
            aria-label="SubNest home"
          >
            <Wordmark />
          </a>
          {children}
          <p className="mt-10 text-[12px] leading-relaxed text-slate-500">
            By continuing you agree to the{" "}
            <a className="underline hover:text-slate-700" href="/terms">
              Terms
            </a>{" "}
            and{" "}
            <a className="underline hover:text-slate-700" href="/privacy">
              Privacy Policy
            </a>
            .
          </p>
        </div>
      </main>
    </div>
  );
}

const TITLES: Record<Mode, { h: string; sub: string }> = {
  signin: { h: "Sign in", sub: "to your SubNest workspace" },
  signup: {
    h: "Create your account",
    sub: "Set up a workspace for your firm, or join one you were invited to.",
  },
  link: {
    h: "Email me a sign-in link",
    sub: "No password needed. The link works once and expires in an hour.",
  },
  forgot: {
    h: "Reset your password",
    sub: "We’ll email you a link to choose a new one.",
  },
};

export function SignIn() {
  const [mode, setMode] = useState<Mode>(() =>
    /[?&]signup\b/.test(window.location.search) ? "signup" : "signin",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  // Show "Continue with Google" only when the Supabase project has Google turned on.
  const [hasGoogle, setHasGoogle] = useState(false);
  useEffect(() => {
    let live = true;
    void googleSignInEnabled().then((on) => live && setHasGoogle(on));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    document.title = `${TITLES[mode].h} — SubNest`;
  }, [mode]);

  // Errors Supabase puts in the URL after a failed email link or Google sign-in.
  useEffect(() => {
    const q = new URLSearchParams(
      window.location.hash.slice(1) || window.location.search,
    );
    const desc = q.get("error_description");
    if (desc) setError(desc.replace(/\+/g, " "));
  }, []);

  const go = (m: Mode) => {
    setMode(m);
    setError(null);
    setNotice(null);
  };

  if (!supabase) {
    return (
      <AuthFrame>
        <h2 className="font-serif text-[30px] leading-tight font-medium tracking-[-0.015em] text-slate-900">
          Sign-in isn’t set up yet
        </h2>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-600">
          This deployment has no account service configured. The site owner
          needs to add the Supabase project URL and anon key (VITE_SUPABASE_URL
          and VITE_SUPABASE_ANON_KEY) and redeploy.
        </p>
      </AuthFrame>
    );
  }
  const sb = supabase;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const em = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em))
      return setError("Enter a valid email address.");
    if ((mode === "signin" || mode === "signup") && !password)
      return setError("Enter your password.");
    if (mode === "signup" && password.length < 8)
      return setError("Use at least 8 characters for your password.");
    setBusy("form");
    try {
      if (mode === "signin") {
        const { error: err } = await sb.auth.signInWithPassword({
          email: em,
          password,
        });
        if (err)
          setError(
            /confirm/i.test(err.message)
              ? "Confirm your email first: open the link we sent you."
              : "That email and password don’t match an account.",
          );
      } else if (mode === "signup") {
        const { data, error: err } = await sb.auth.signUp({
          email: em,
          password,
          options: { emailRedirectTo: authRedirect() },
        });
        if (err)
          setError(
            /registered|exists/i.test(err.message)
              ? "An account with that email already exists. Sign in instead."
              : err.message,
          );
        else if (!data.session)
          setNotice(
            `We sent a confirmation link to ${em}. Open it to finish creating your account.`,
          );
      } else if (mode === "link") {
        const { error: err } = await sb.auth.signInWithOtp({
          email: em,
          options: { emailRedirectTo: authRedirect() },
        });
        if (err)
          setError(
            /rate|seconds/i.test(err.message)
              ? "Please wait a minute before requesting another link."
              : err.message,
          );
        else setNotice(`Check ${em} for a sign-in link.`);
      } else {
        const { error: err } = await sb.auth.resetPasswordForEmail(em, {
          redirectTo: authRedirect(),
        });
        if (err)
          setError(
            /rate|seconds/i.test(err.message)
              ? "Please wait a minute before requesting another email."
              : err.message,
          );
        else
          setNotice(
            `If an account exists for ${em}, a reset link is on its way.`,
          );
      }
    } catch {
      setError(
        "Couldn’t reach the sign-in service. Check your connection and try again.",
      );
    } finally {
      setBusy(null);
    }
  };

  const google = async () => {
    setError(null);
    setBusy("google");
    const { error: err } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: authRedirect() },
    });
    if (err) {
      setError(
        "Google sign-in isn’t available right now. Use your email instead.",
      );
      setBusy(null);
    }
  };

  const t = TITLES[mode];
  return (
    <AuthFrame>
      <h2 className="font-serif text-[30px] leading-tight font-medium tracking-[-0.015em] text-slate-900">
        {t.h}
      </h2>
      <p className="mt-1.5 text-[14px] text-slate-600">{t.sub}</p>

      {hasGoogle && (mode === "signin" || mode === "signup") && (
        <>
          <Button
            variant="secondary"
            className="mt-7 h-11 w-full text-[14.5px]"
            onClick={google}
            loading={busy === "google"}
            disabled={!!busy}
          >
            {busy !== "google" && <GoogleMark />}
            Continue with Google
          </Button>
          <div
            className="my-5 flex items-center gap-3 text-[12px] text-slate-500"
            aria-hidden="true"
          >
            <span className="h-px flex-1 bg-slate-200" /> or with email{" "}
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        </>
      )}

      <form
        onSubmit={submit}
        className={cx(
          "space-y-4",
          mode === "link" || mode === "forgot" || !hasGoogle ? "mt-7" : "",
        )}
        noValidate
      >
        <Field label="Work email">
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={!!busy}
            className={inputCls}
          />
        </Field>
        {(mode === "signin" || mode === "signup") && (
          <Field
            label="Password"
            hint={mode === "signup" ? "At least 8 characters" : undefined}
          >
            <input
              type="password"
              autoComplete={
                mode === "signup" ? "new-password" : "current-password"
              }
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === "signup" ? 8 : undefined}
              disabled={!!busy}
              className={inputCls}
            />
          </Field>
        )}
        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="ok">{notice}</Alert>}
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[14.5px]"
          loading={busy === "form"}
          disabled={!!busy}
        >
          {mode === "signin"
            ? "Sign in"
            : mode === "signup"
              ? "Create account"
              : mode === "link"
                ? "Send sign-in link"
                : "Send reset link"}
        </Button>
      </form>

      {mode !== "signup" && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px]">
          {mode === "signin" ? (
            <>
              <button
                type="button"
                className="font-semibold text-ink-700 hover:underline"
                onClick={() => go("link")}
              >
                Email me a sign-in link
              </button>
              <button
                type="button"
                className="text-slate-600 hover:underline"
                onClick={() => go("forgot")}
              >
                Forgot password?
              </button>
            </>
          ) : (
            <button
              type="button"
              className="font-semibold text-ink-700 hover:underline"
              onClick={() => go("signin")}
            >
              ← Back to sign in
            </button>
          )}
        </div>
      )}
      <p className="mt-6 border-t border-slate-200 pt-5 text-[13.5px] text-slate-600">
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <button
              type="button"
              className="font-semibold text-ink-700 hover:underline"
              onClick={() => go("signin")}
            >
              Sign in
            </button>
          </>
        ) : (
          <>
            New to SubNest?{" "}
            <button
              type="button"
              className="font-semibold text-ink-700 hover:underline"
              onClick={() => go("signup")}
            >
              Create an account
            </button>
          </>
        )}
      </p>
    </AuthFrame>
  );
}

/** After a password-reset link: choose a new password. */
export function ResetPassword() {
  const ws = useWorkspace();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    setBusy(true);
    const { error: err } = (await supabase?.auth.updateUser({ password })) ?? {
      error: null,
    };
    setBusy(false);
    if (err) return setError(err.message);
    ws.finishRecovery();
  };
  return (
    <AuthFrame>
      <h2 className="font-serif text-[30px] leading-tight font-medium tracking-[-0.015em] text-slate-900">
        Choose a new password
      </h2>
      <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
        <Field label="New password" hint="At least 8 characters">
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
            disabled={busy}
          />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[14.5px]"
          loading={busy}
        >
          Save password
        </Button>
      </form>
    </AuthFrame>
  );
}

/** First sign-in with no invitation: name the firm's workspace. */
export function Onboarding() {
  const ws = useWorkspace();
  const [firm, setFirm] = useState("");
  const [name, setName] = useState(() => nameFromSession(ws.session));
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    document.title = "Set up your workspace — SubNest";
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!firm.trim()) return setError("Enter your firm’s name.");
    if (!name.trim()) return setError("Enter your name.");
    setBusy(true);
    setError(await ws.createWorkspace(firm.trim(), name.trim(), title.trim()));
    setBusy(false);
  };
  return (
    <AuthFrame>
      <h2 className="font-serif text-[30px] leading-tight font-medium tracking-[-0.015em] text-slate-900">
        Set up your workspace
      </h2>
      <p className="mt-1.5 text-[14px] text-slate-600">
        Signed in as{" "}
        <span className="font-semibold text-slate-800">
          {ws.session?.user.email}
        </span>
        . You’ll be the workspace admin and can invite your team next.
      </p>
      <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
        <Field label="Firm name">
          <input
            value={firm}
            onChange={(e) => setFirm(e.target.value)}
            placeholder="e.g. Hudson Ridge Partners"
            className={inputCls}
            disabled={busy}
            maxLength={120}
            autoFocus
          />
        </Field>
        <Field label="Your name">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            className={inputCls}
            disabled={busy}
            maxLength={120}
          />
        </Field>
        <Field label="Your title" hint="Optional">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Managing Director"
            autoComplete="organization-title"
            className={inputCls}
            disabled={busy}
            maxLength={120}
          />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <Button
          type="submit"
          variant="primary"
          className="h-11 w-full text-[14.5px]"
          loading={busy}
        >
          Create workspace
        </Button>
      </form>
      <p className="mt-5 text-[13px] leading-relaxed text-slate-600">
        Joining a colleague’s workspace? Ask an admin to invite{" "}
        <span className="font-semibold">{ws.session?.user.email}</span>, then{" "}
        <button
          type="button"
          className="font-semibold text-ink-700 hover:underline"
          onClick={() => void ws.refresh().then(() => window.location.reload())}
        >
          check again
        </button>
        . Wrong account?{" "}
        <button
          type="button"
          className="font-semibold text-ink-700 hover:underline"
          onClick={() => void ws.signOut()}
        >
          Sign out
        </button>
        .
      </p>
    </AuthFrame>
  );
}

/** Loading spinner, or a load error with a retry. */
export function WorkspaceLoading() {
  const ws = useWorkspace();
  if (ws.status === "error")
    return (
      <AuthFrame>
        <h2 className="font-serif text-[28px] leading-tight font-medium text-slate-900">
          We couldn’t open your workspace
        </h2>
        <p className="mt-2 text-[14px] text-slate-600">{ws.loadError}</p>
        <div className="mt-6 flex gap-2">
          <Button variant="primary" onClick={() => window.location.reload()}>
            Try again
          </Button>
          <Button onClick={() => void ws.signOut()}>Sign out</Button>
        </div>
      </AuthFrame>
    );
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-slate-50"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-4 text-[13px] text-slate-500">
        <Wordmark />
        <span className="h-1 w-32 overflow-hidden rounded-full bg-slate-200">
          <span className="block h-full w-1/3 animate-[loadbar_1.1s_ease-in-out_infinite] rounded-full bg-ink-600" />
        </span>
        Opening your workspace…
      </div>
    </div>
  );
}
