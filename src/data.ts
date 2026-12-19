import { createClient } from '@supabase/supabase-js'
import {
  AUTH_CALLBACK_PATH,
  describeAuthError,
  type AuthFlowKind,
  type CallbackPayload,
} from '../shared/auth'
import { buildGuide } from '../shared/guide'
import type { Guide, Source, Task, TaskFields, Workspace } from '../shared/types'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const loginDomain = import.meta.env.VITE_LOGIN_DOMAIN || 'heads.example.org'
export const demo = import.meta.env.MODE === 'demo'
export const configured = !!url && !!key && !url.includes('your-project') && !key.startsWith('your-')
export const db = createClient(configured ? url : 'http://127.0.0.1:54321', configured ? key : 'unset', {
  auth: { detectSessionInUrl: false, autoRefreshToken: !demo },
})

const PENDING_SETUP_KEY = 'smp_password_setup'

export class UnapprovedAccountError extends Error {
  constructor() {
    super('This account is not approved for Samarpana yet. Contact the tech team.')
  }
}

export function getPendingPasswordFlow(): AuthFlowKind | null {
  try {
    const value = sessionStorage.getItem(PENDING_SETUP_KEY)
    return value === 'invite' || value === 'recovery' ? value : null
  } catch {
    return null
  }
}

export function setPendingPasswordFlow(flow: AuthFlowKind | null) {
  try {
    if (flow) sessionStorage.setItem(PENDING_SETUP_KEY, flow)
    else sessionStorage.removeItem(PENDING_SETUP_KEY)
  } catch {
    /* Ignore storage access issues in restricted browsers. */
  }
}

export function clearAuthUrl() {
  try {
    window.history.replaceState({}, '', '/')
  } catch {
    /* Ignore history errors. */
  }
}

function callbackUrl(flow: AuthFlowKind) {
  return window.location.origin + AUTH_CALLBACK_PATH + '?type=' + flow
}

export async function consumeAuthCallback(
  payload: Exclude<CallbackPayload, { kind: 'none' | 'error' }>,
): Promise<{ flow: AuthFlowKind; email: string | null }> {
  const flow: AuthFlowKind = payload.flow ?? 'recovery'
  setPendingPasswordFlow(flow)
  try {
    const result =
      payload.kind === 'token_hash'
        ? await db.auth.verifyOtp({ token_hash: payload.tokenHash, type: payload.flow })
        : payload.kind === 'pkce'
          ? await db.auth.exchangeCodeForSession(payload.code)
          : await db.auth.setSession({
              access_token: payload.accessToken,
              refresh_token: payload.refreshToken,
            })
    if (result.error) {
      setPendingPasswordFlow(null)
      if (result.error.status === 429) {
        throw new Error('Too many attempts. Wait a moment and try again.')
      }
      if (!result.error.status || result.error.status >= 500) {
        throw new Error('Could not reach the sign-in service. Check your connection and try again.')
      }
      throw new Error(describeAuthError(result.error.code ?? null, result.error.message, flow))
    }
    return { flow, email: result.data.session?.user.email ?? result.data.user?.email ?? null }
  } catch (e) {
    setPendingPasswordFlow(null)
    if (e instanceof Error) throw e
    throw new Error('Could not reach the sign-in service. Check your connection and try again.')
  }
}

export async function requestPasswordReset(email: string): Promise<void> {
  const clean = email.trim().toLowerCase()
  const { error } = await db.auth.resetPasswordForEmail(clean, {
    redirectTo: callbackUrl('recovery'),
  })
  if (!error) return
  if (error.status === 429) throw new Error('Too many requests. Wait a moment and try again.')
  if (!error.status || error.status >= 500)
    throw new Error('Could not reach the sign-in service. Try again.')
}

export async function updateAccountPassword(password: string): Promise<void> {
  const { error } = await db.auth.updateUser({ password })
  if (error) {
    if (error.status === 429) throw new Error('Too many attempts. Wait a moment and try again.')
    if (error.status === 401 || error.status === 403)
      throw new Error('This session expired before your password was saved. Request a new link.')
    if (error.code === 'weak_password')
      throw new Error('Choose a stronger password and try again.')
    if (error.code === 'same_password')
      throw new Error('Choose a different password from your current one.')
    if (!error.status || error.status >= 500)
      throw new Error('Could not save your password. Check your connection and try again.')
    throw new Error(error.message || 'Could not save your password. Try again.')
  }
  setPendingPasswordFlow(null)
}

export async function readWorkspace(): Promise<Workspace> {
  const { data, error } = await db.rpc('read_workspace')
  if (error?.code === 'PGRST301' || (demo && error?.message === 'Sign in again.')) {
    await db.auth.signOut({ scope: 'local' })
    throw new Error('Your session expired. Sign in again.')
  }
  if (error) throw new Error('Could not load checklists. Check your connection and try again.')
  if (!data?.profile || !data.domains?.length) throw new UnapprovedAccountError()
  return data
}

export async function writeTask(domain: string, fields: TaskFields, task?: Task) {
  const query = task
    ? db.from('tasks').update(fields).eq('id', task.id).eq('updated_at', task.updated_at)
    : db.from('tasks').insert({ ...fields, domain_id: domain })
  check(await query.select('id'))
}
export async function changeTask(task: Task, action: 'delete' | 'toggle') {
  const query =
    action === 'delete'
      ? db.from('tasks').delete()
      : db.from('tasks').update({ is_completed: !task.is_completed })
  check(await query.eq('id', task.id).eq('updated_at', task.updated_at).select('id'))
}
function check({ data, error }: { data: unknown[] | null; error: unknown }) {
  if (error) throw new Error('Could not save this change. Check your connection and access.')
  if (data?.length !== 1)
    throw new Error('This task changed elsewhere. Refresh the checklist and try again.')
}

export async function requestGuide(domainId: string | null): Promise<Guide> {
  const {
    data: { session },
  } = await db.auth.getSession()
  if (!session) throw new Error('Sign in again to generate a report.')
  let response: Response | undefined
  try {
    response = await fetch('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ domainId }),
      signal: AbortSignal.timeout(41000),
    })
  } catch {
    /* The direct path below still enforces database permissions. */
  }
  if (response?.status === 401 || response?.status === 403)
    throw new Error('Access denied. Check your account and sign in again.')
  if (response?.ok && response.headers.get('Content-Type')?.includes('application/json')) {
    const guide = (await response.json()) as Guide
    if (guide?.chapters?.length) return guide
  }
  const { data, error } = await db.rpc('report_source', { p_domain_id: domainId })
  if (error || !data) throw new Error('Could not retrieve the tasks for this guide. Try again.')
  return buildGuide(data as Source, 'The AI endpoint is unavailable. This guide uses your saved tasks.')
}
