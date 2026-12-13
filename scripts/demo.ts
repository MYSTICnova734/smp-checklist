// Loopback-only Supabase API fixture. Never shipped in dist or Pages Functions.
// It intentionally has no external AI provider and no access to hosted accounts.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { build } from 'vite'
import { privateAccounts } from './accounts.ts'
import { addProfiles, asHead, openLocal } from './local-db.ts'
import { reportHandler } from '../server/report.ts'

const testing = process.argv.includes('--test')
const root = testing ? '.private/test' : '.private'
const port = testing ? 4197 : 4173
const origin = 'http://127.0.0.1:' + port
const publicKey = 'local-demo'
const accountFile = root + '/demo-accounts.json'
const suffix = 'demo.example.org'
const outDir = root + '/demo-site'
const devEnv = { SUPABASE_URL: origin, SUPABASE_PUBLISHABLE_KEY: publicKey }
mkdirSync(root, { recursive: true, mode: 0o700 })
const { db, domains } = await openLocal(root + '/demo-pg')
if (testing) await db.exec('truncate public.tasks')
const accounts = privateAccounts(accountFile, 'local-demo', domains, suffix)
const ids = await addProfiles(db, accounts)
const sessions = new Map<string, { id: string; email: string; expires: number }>()
const attempts = new Map<string, number[]>()
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const denied = () => json({ message: 'Access denied', code: '42501' }, 403)

async function api(req: Request, url: URL): Promise<Response> {
  const path = url.pathname
  if (path === '/api/report') return reportHandler(req, devEnv)
  if (
    path === '/auth/v1/token' &&
    req.method === 'POST' &&
    url.searchParams.get('grant_type') === 'password'
  ) {
    const { email, password } = (await req.json()) as { email: string; password: string }
    const a = accounts.find((a) => a.email === email)
    const times = (attempts.get(email) ?? []).filter((ts) => Date.now() - ts < 60000)
    if (times.length >= 12) return json({ message: 'Too many attempts' }, 429)
    const input = Buffer.from(password || '')
    if (
      !a ||
      input.length !== Buffer.byteLength(a.password) ||
      !timingSafeEqual(input, Buffer.from(a.password))
    ) {
      if (a) attempts.set(email, [...times, Date.now()])
      return json({ error: 'invalid_grant', error_description: 'Invalid login credentials' }, 400)
    }
    attempts.delete(email)
    const token = randomBytes(32).toString('hex')
    const user = { id: ids.get(a.username)!, email, expires: Date.now() + 8 * 3600000 }
    sessions.set(token, user)
    return json({
      access_token: token,
      refresh_token: randomBytes(32).toString('hex'),
      expires_in: 28800,
      token_type: 'bearer',
      user: { id: user.id, email, aud: 'authenticated', role: 'authenticated' },
    })
  }
  const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
  const session = sessions.get(token)
  if (path === '/auth/v1/logout') {
    sessions.delete(token)
    return new Response(null, { status: 204 })
  }
  if (!session || Date.now() >= session.expires) return json({ message: 'Sign in again.' }, 401)
  if (path === '/auth/v1/user') return json({ id: session.id, email: session.email })
  const body = ['POST', 'PATCH'].includes(req.method)
    ? ((await req.json()) as Record<string, unknown>)
    : {}
  const run = (sql: string, args?: unknown[]) => asHead(db, session.id, sql, args)
  if (path.startsWith('/rest/v1/rpc/') && req.method === 'POST') {
    const routes = {
      read_workspace: ['select public.read_workspace() as data', []],
      report_source: ['select public.report_source($1) as data', [body.p_domain_id]],
      claim_report_slot: ['select public.claim_report_slot() as data', []],
    } as const
    const name = path.slice('/rest/v1/rpc/'.length)
    if (!Object.hasOwn(routes, name)) return denied()
    const [sql, args] = routes[name as keyof typeof routes]
    return json((await run(sql, [...args]))[0].data)
  }
  if (path === '/rest/v1/tasks') {
    // All SQL is fixed. The demo accepts only the mutation shapes used by the UI.
    const values = [body.title, body.description, body.deadline, body.notes]
    const match = ['id', 'updated_at'].map((k) => url.searchParams.get(k)?.replace(/^eq\./, ''))
    const where = ' where id=$1 and updated_at=$2 returning id'
    if (req.method === 'POST')
      return json(
        await run(
          'insert into public.tasks(title,description,deadline,notes,domain_id) values($1,$2,$3,$4,$5) returning id',
          [...values, body.domain_id],
        ),
        201,
      )
    if (req.method === 'DELETE') return json(await run('delete from public.tasks' + where, match))
    if (req.method === 'PATCH' && typeof body.is_completed === 'boolean')
      return json(
        await run('update public.tasks set is_completed=$3' + where, [...match, body.is_completed]),
      )
    if (req.method === 'PATCH')
      return json(
        await run('update public.tasks set title=$3,description=$4,deadline=$5,notes=$6' + where, [
          ...match,
          ...values,
        ]),
      )
  }
  return denied()
}

async function handle(req: IncomingMessage) {
  if (req.headers.host !== '127.0.0.1:' + port || (req.headers.origin && req.headers.origin !== origin))
    return denied()
  const url = new URL(req.url || '/', origin)
  if (
    req.method === 'GET' &&
    (url.pathname === '/' || /^\/assets\/[a-zA-Z0-9_.-]+\.(js|css)$/.test(url.pathname))
  ) {
    const file = url.pathname === '/' ? '/index.html' : url.pathname
    const type = file.endsWith('.js')
      ? 'text/javascript'
      : file.endsWith('.css')
        ? 'text/css'
        : 'text/html'
    return new Response(readFileSync(outDir + file), {
      headers: { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
  let body = ''
  req.setEncoding('utf8')
  for await (const part of req) {
    body += part
    if (body.length > 60000) return denied()
  }
  return api(
    new Request(url, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: body || undefined,
    }),
    url,
  )
}

process.env.VITE_SUPABASE_URL = origin
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = publicKey
process.env.VITE_LOGIN_DOMAIN = suffix
await build({ mode: 'demo', envFile: false, build: { outDir, emptyOutDir: true }, logLevel: 'warn' })
const server = createServer(async (req, res) => {
  const result = await handle(req).catch(denied)
  res.writeHead(result.status, Object.fromEntries(result.headers))
  res.end(Buffer.from(await result.arrayBuffer()))
})
server.listen(port, '127.0.0.1', () => {
  console.log('Local demo available at ' + origin)
  console.log('Open ' + accountFile + ' for your private usernames and passwords.')
})
async function stop() {
  server.close()
  await db.close()
  process.exit(0)
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
