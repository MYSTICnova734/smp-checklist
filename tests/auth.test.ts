import test from 'node:test'
import assert from 'node:assert/strict'
import { AUTH_CALLBACK_PATH, parseAuthCallback, validateNewPassword } from '../shared/auth.ts'

const origin = 'https://smp.example.org'

test('parses token_hash invite and recovery callbacks', () => {
  const invite = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}?token_hash=abc123&type=invite`,
  )
  assert.deepEqual(invite, { kind: 'token_hash', tokenHash: 'abc123', flow: 'invite' })

  const recovery = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}?token_hash=xyz789&type=recovery`,
  )
  assert.deepEqual(recovery, { kind: 'token_hash', tokenHash: 'xyz789', flow: 'recovery' })
})

test('rejects token_hash with missing or unsupported type', () => {
  const missing = parseAuthCallback(`${origin}${AUTH_CALLBACK_PATH}?token_hash=abc`)
  assert.equal(missing.kind, 'error')
  const unknown = parseAuthCallback(`${origin}${AUTH_CALLBACK_PATH}?token_hash=abc&type=signup`)
  assert.equal(unknown.kind, 'error')
})

test('parses PKCE code and implicit hash tokens without trusting role/domain params', () => {
  const pkce = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}?code=pkce-code&type=invite&role=club_head&domain=tech`,
  )
  assert.deepEqual(pkce, { kind: 'pkce', code: 'pkce-code', flow: 'invite' })

  const implicit = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}#access_token=at&refresh_token=rt&type=recovery&role=club_head`,
  )
  assert.deepEqual(implicit, {
    kind: 'tokens',
    accessToken: 'at',
    refreshToken: 'rt',
    flow: 'recovery',
  })
})

test('maps callback errors cleanly for hash, query, and bare callback path', () => {
  const expiredInvite = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&type=invite`,
  )
  assert.equal(expiredInvite.kind, 'error')
  assert.equal(expiredInvite.flow, 'invite')
  assert.match(expiredInvite.message, /invite link has expired/i)

  const expiredRecovery = parseAuthCallback(
    `${origin}${AUTH_CALLBACK_PATH}?error=access_denied&error_code=otp_expired&type=recovery`,
  )
  assert.equal(expiredRecovery.kind, 'error')
  assert.equal(expiredRecovery.flow, 'recovery')
  assert.match(expiredRecovery.message, /password reset link/i)

  const bare = parseAuthCallback(`${origin}${AUTH_CALLBACK_PATH}`)
  assert.equal(bare.kind, 'error')

  const normal = parseAuthCallback(`${origin}/`)
  assert.deepEqual(normal, { kind: 'none' })
})

test('validates new password length and confirmation', () => {
  assert.match(validateNewPassword('short', 'short') ?? '', /8 characters/)
  assert.match(validateNewPassword('longenough1', 'longenough2') ?? '', /do not match/)
  assert.match(validateNewPassword('a'.repeat(73), 'a'.repeat(73)) ?? '', /72 characters/)
  assert.equal(validateNewPassword('SafePass123!', 'SafePass123!'), null)
})
