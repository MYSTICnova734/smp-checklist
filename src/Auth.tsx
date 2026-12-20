import { useState } from 'react'
import type { FormEvent } from 'react'
import { MIN_PASSWORD_LENGTH, validateNewPassword, type AuthFlowKind } from '../shared/auth'
import { configured, db, requestPasswordReset, updateAccountPassword } from './data'

export function LoginView({ onForgot, notice }: { onForgot: () => void; notice?: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const email = String(data.get('login')).trim().toLowerCase()
    setBusy(true)
    setError('')
    try {
      const { error } = await db.auth.signInWithPassword({
        email,
        password: String(data.get('password')),
      })
      if (error)
        setError(
          error.status === 429
            ? 'Too many attempts. Try again later.'
            : !error.status || error.status >= 500
              ? 'Could not reach the sign-in service. Try again.'
              : 'Incorrect email or password.',
        )
    } catch {
      setError('Could not reach the sign-in service. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <h1>Sign in</h1>
      <p className="hint">For Samarpana club heads and domain heads.</p>
      {configured ? (
        <>
          {notice && (
            <p className="notice mt-5" role="status">
              {notice}
            </p>
          )}
          <form onSubmit={signIn} className="mt-7 grid gap-5">
            <label>
              Email address
              <input
                type="email"
                name="login"
                autoCapitalize="none"
                autoComplete="email"
                required
              />
            </label>
            <div>
              <label>
                Password
                <input type="password" name="password" autoComplete="current-password" required />
              </label>
              <div className="mt-2 flex justify-end">
                <button type="button" className="link text-[13px]" onClick={onForgot}>
                  Forgot password?
                </button>
              </div>
            </div>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary mt-1" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="help mt-6">
            Access is invite-only. Contact the tech team if you need an invite.
          </p>
        </>
      ) : (
        <p role="alert" className="error mt-6">
          Supabase is not configured. Follow the README to connect a project or run the local demo.
        </p>
      )}
    </main>
  )
}

export function ForgotPasswordView({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await requestPasswordReset(email)
      setSent(true)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not send a reset link. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <h1>Forgot password</h1>
      <p className="hint">Enter your approved email address to receive a password reset link.</p>
      {sent ? (
        <div className="mt-6 grid gap-5">
          <p className="notice" role="status">
            If an account exists for that email, we sent a password reset link. Check your inbox and
            spam folder.
          </p>
          <button type="button" className="secondary" onClick={onBack}>
            Back to sign in
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-7 grid gap-5">
          <label>
            Email
            <input
              type="email"
              name="email"
              autoCapitalize="none"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary mt-1" disabled={busy}>
            {busy ? 'Sending link…' : 'Send reset link'}
          </button>
          <button type="button" className="link justify-self-center" onClick={onBack}>
            Back to sign in
          </button>
        </form>
      )}
    </main>
  )
}

export function VerifyLinkView({
  flow,
  busy,
  onContinue,
  onCancel,
}: {
  flow: AuthFlowKind
  busy: boolean
  onContinue: () => void
  onCancel: () => void
}) {
  const isInvite = flow === 'invite'
  return (
    <main className="login">
      <h1>{isInvite ? 'Finish signup' : 'Reset password'}</h1>
      <p className="hint">
        {isInvite
          ? 'Verify your invite link to choose your Samarpana password.'
          : 'Verify your reset link to choose a new Samarpana password.'}
      </p>
      <div className="mt-7 grid gap-4">
        <button type="button" className="primary" disabled={busy} onClick={onContinue}>
          {busy ? 'Verifying link…' : 'Continue'}
        </button>
        <button
          type="button"
          className="link justify-self-center"
          disabled={busy}
          onClick={onCancel}
        >
          Back to sign in
        </button>
      </div>
    </main>
  )
}

export function SetPasswordView({
  flow,
  email,
  onComplete,
  onCancel,
}: {
  flow: AuthFlowKind
  email: string | null
  onComplete: () => void
  onCancel: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const isInvite = flow === 'invite'
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const password = String(data.get('password'))
    const confirm = String(data.get('confirm'))
    const invalid = validateNewPassword(password, confirm)
    if (invalid) {
      setError(invalid)
      return
    }
    setBusy(true)
    setError('')
    try {
      await updateAccountPassword(password)
      onComplete()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your password. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="login">
      <h1>{isInvite ? 'Finish signup' : 'Reset password'}</h1>
      <p className="hint">
        {isInvite
          ? 'Choose a password you can keep using to sign in to Samarpana.'
          : 'Choose a new password for your Samarpana account.'}
      </p>
      {email && (
        <p className="notice mt-5">
          Account: <strong>{email}</strong>
        </p>
      )}
      <form onSubmit={submit} noValidate className="mt-6 grid gap-5">
        <label>
          New password
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
          <span className="help">Use at least {MIN_PASSWORD_LENGTH} characters.</span>
        </label>
        <label>
          Confirm password
          <input
            type="password"
            name="confirm"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary mt-1" disabled={busy}>
          {busy ? 'Saving password…' : isInvite ? 'Set password and continue' : 'Save new password'}
        </button>
        <button type="button" className="link justify-self-center" disabled={busy} onClick={onCancel}>
          Cancel and sign out
        </button>
      </form>
    </main>
  )
}

export function LinkErrorView({
  flow,
  message,
  onForgot,
  onBack,
}: {
  flow: AuthFlowKind | null
  message: string
  onForgot: () => void
  onBack: () => void
}) {
  return (
    <main className="login">
      <h1>{flow === 'invite' ? 'Invite link unavailable' : 'Link unavailable'}</h1>
      <p className="error mt-5" role="alert">
        {message}
      </p>
      <div className="mt-6 grid gap-3">
        <button type="button" className="primary" onClick={onForgot}>
          Request a new reset link
        </button>
        <button type="button" className="secondary" onClick={onBack}>
          Back to sign in
        </button>
      </div>
    </main>
  )
}

export function UnapprovedView({ email, onLogout }: { email: string | null; onLogout: () => void }) {
  return (
    <main className="login">
      <h1>Access pending</h1>
      <p className="error mt-5" role="alert">
        This account is not approved for Samarpana yet. Contact the tech team to request access.
      </p>
      {email && (
        <p className="help mt-4">
          Signed in as <strong>{email}</strong>
        </p>
      )}
      <button type="button" className="primary mt-6 w-full" onClick={onLogout}>
        Log out
      </button>
    </main>
  )
}
