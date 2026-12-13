import { createClient } from '@supabase/supabase-js'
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

export async function readWorkspace(): Promise<Workspace> {
  const { data, error } = await db.rpc('read_workspace')
  if (error?.code === 'PGRST301' || (demo && error?.message === 'Sign in again.')) {
    await db.auth.signOut({ scope: 'local' })
    throw new Error('Your session expired. Sign in again.')
  }
  if (error) throw new Error('Could not load checklists. Check your connection and try again.')
  if (!data?.profile || !data.domains?.length)
    throw new Error('This account does not have a head profile. Contact your club head.')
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
