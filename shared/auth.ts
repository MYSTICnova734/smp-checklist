export const AUTH_CALLBACK_PATH = '/auth/callback'
export const MIN_PASSWORD_LENGTH = 8

export type AuthFlowKind = 'invite' | 'recovery'

export type CallbackPayload =
  | { kind: 'none' }
  | { kind: 'error'; flow: AuthFlowKind | null; message: string }
  | { kind: 'token_hash'; tokenHash: string; flow: AuthFlowKind }
  | { kind: 'pkce'; code: string; flow: AuthFlowKind | null }
  | { kind: 'tokens'; accessToken: string; refreshToken: string; flow: AuthFlowKind | null }

export function parseFlowKind(raw: string | null): AuthFlowKind | null {
  if (raw === 'invite' || raw === 'recovery') return raw
  return null
}

export function describeAuthError(
  code: string | null,
  description: string | null,
  flow: AuthFlowKind | null,
): string {
  const detail = `${code ?? ''} ${description ?? ''}`.toLowerCase()
  if (detail.includes('otp_expired') || detail.includes('expired') || detail.includes('invalid')) {
    return flow === 'invite'
      ? 'This invite link has expired or was already used. Ask the tech team for a new invite, or use Forgot password if you already finished signup.'
      : 'This link has expired or was already used. Request a new password reset link below.'
  }
  if (detail.includes('access_denied')) {
    return flow === 'invite'
      ? 'This invite link could not be verified. Ask the tech team for a fresh invite.'
      : 'This link could not be verified. Request a new link and try again.'
  }
  return flow === 'invite'
    ? 'Could not finish opening your invite link. Ask the tech team for a new invite or try signing in.'
    : 'Could not verify this link. Request a new link or return to sign in.'
}

export function parseAuthCallback(href: string): CallbackPayload {
  const url = new URL(href)
  const query = url.searchParams
  const hash = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : url.hash)
  const flow = parseFlowKind(hash.get('type') ?? query.get('type'))

  const errorCode = hash.get('error_code') ?? query.get('error_code') ?? hash.get('error') ?? query.get('error')
  const errorDescription = hash.get('error_description') ?? query.get('error_description')
  if (errorCode || errorDescription) {
    return {
      kind: 'error',
      flow,
      message: describeAuthError(errorCode, errorDescription, flow),
    }
  }

  const tokenHash = query.get('token_hash')
  if (tokenHash) {
    const tokenFlow = parseFlowKind(query.get('type'))
    if (!tokenFlow) {
      return {
        kind: 'error',
        flow: null,
        message: 'This link is missing required details. Request a new link or return to sign in.',
      }
    }
    return { kind: 'token_hash', tokenHash, flow: tokenFlow }
  }

  const code = query.get('code')
  if (code) {
    return { kind: 'pkce', code, flow }
  }

  const accessToken = hash.get('access_token')
  const refreshToken = hash.get('refresh_token')
  if (accessToken && refreshToken) {
    return { kind: 'tokens', accessToken, refreshToken, flow }
  }

  if (url.pathname === AUTH_CALLBACK_PATH) {
    return {
      kind: 'error',
      flow,
      message:
        flow === 'invite'
          ? 'This invite link is incomplete or has expired. Ask the tech team for a new invite.'
          : 'This link is incomplete or has expired. Request a new password reset link or return to sign in.',
    }
  }

  return { kind: 'none' }
}

export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH)
    return `Choose a password with at least ${MIN_PASSWORD_LENGTH} characters.`
  if (password.length > 72) return 'Password must be 72 characters or fewer.'
  if (password !== confirm) return 'Passwords do not match.'
  return null
}
