import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { FormEvent } from 'react'
import { ChevronRight, FileText, LogOut } from 'lucide-react'
import type { Guide, Workspace } from '../shared/types'
import { configured, db, demo, loginDomain, readWorkspace, requestGuide } from './data'
import Tasks from './Tasks'
import Report from './Report'
import './styles.css'

function Header({ name, logout }: { name?: string; logout?: () => void }) {
  return (
    <header>
      <div className="frame flex h-16 items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="brand">Samarpana</span>
          {demo && <span className="demo">Local demo</span>}
        </div>
        {logout && (
          <div className="flex items-center gap-5">
            <span className="hidden text-slate-600 sm:inline">{name}</span>
            <button className="link" onClick={logout}>
              <LogOut />
              Log out
            </button>
          </div>
        )}
      </div>
    </header>
  )
}

function Login() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('login')).trim().toLowerCase()
    setBusy(true)
    setError('')
    try {
      const { error } = await db.auth.signInWithPassword({
        email: name.includes('@') ? name : name + '@' + loginDomain,
        password: String(data.get('password')),
      })
      if (error)
        setError(
          error.status === 429
            ? 'Too many attempts. Try again later.'
            : !error.status || error.status >= 500
              ? 'Could not reach the sign-in service. Try again.'
              : 'Incorrect username or password.',
        )
    } catch {
      setError('Could not reach the sign-in service. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <Header />
      <main className="login">
        <h1>Sign in</h1>
        <p className="hint">For Samarpana club heads and domain heads.</p>
        {configured ? (
          <form onSubmit={signIn} className="mt-7 grid gap-5">
            <label>
              Username or email
              <input name="login" autoCapitalize="none" autoComplete="username" required />
            </label>
            <label>
              Password
              <input type="password" name="password" autoComplete="current-password" required />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary mt-1" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        ) : (
          <p role="alert" className="error mt-6">
            Supabase is not configured. Follow the README to connect a project or run the local demo.
          </p>
        )}
      </main>
    </>
  )
}

function Domains({
  data,
  open,
  generate,
  generating,
}: {
  data: Workspace
  open: (id: string) => void
  generate: () => void
  generating: boolean
}) {
  return (
    <>
      <div className="title-row">
        <div>
          <h1>Domains</h1>
          <p className="hint">Open a checklist to review tasks and prepare a handover guide.</p>
        </div>
        <button className="primary" onClick={generate} disabled={generating}>
          <FileText />
          {generating ? 'Preparing report…' : 'Generate Consolidated Report'}
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Domain</th>
              <th>Total</th>
              <th>Completed</th>
              <th>Pending</th>
              <th>
                <span className="sr-only">Checklist</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.domains.map((domain) => {
              const tasks = data.tasks.filter((t) => t.domain_id === domain.id)
              const done = tasks.filter((t) => t.is_completed).length
              return (
                <tr key={domain.id}>
                  <th scope="row">{domain.name}</th>
                  <td>{tasks.length}</td>
                  <td className={done ? 'font-medium text-emerald-800' : ''}>{done}</td>
                  <td>{tasks.length - done}</td>
                  <td>
                    <button
                      aria-label={'Open ' + domain.name}
                      disabled={generating}
                      className="link"
                      onClick={() => open(domain.id)}
                    >
                      <span>Open</span>
                      <ChevronRight />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Home() {
  const [data, setData] = useState<Workspace>()
  const [chosen, setChosen] = useState<string | null>(null)
  const [guide, setGuide] = useState<Guide>()
  const [dirty, setDirty] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  async function reload() {
    const request = ++sequence.current
    setError('')
    try {
      const snapshot = await readWorkspace()
      if (request === sequence.current) setData(snapshot)
    } catch (e) {
      if (request === sequence.current)
        setError(e instanceof Error ? e.message : 'Could not load your tasks.')
    }
  }
  useEffect(() => {
    void reload()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const canLeave = () =>
    !dirty || window.confirm('Leave without downloading your edited guide? Your edits will be lost.')
  async function logout() {
    if (!canLeave()) return
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) setError('Could not sign out. Check your connection and try again.')
  }
  const club = data?.profile.role === 'club_head'
  const domain = data?.domains.find((d) => d.id === (club ? chosen : data.profile.domain_id))
  function select(id: string | null) {
    setChosen(id)
    window.scrollTo(0, 0)
    void reload()
  }
  async function generate() {
    setError('')
    setGenerating(true)
    try {
      const result = await requestGuide(domain?.id ?? null)
      setGuide(result)
      window.scrollTo(0, 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not prepare this guide.')
    } finally {
      setGenerating(false)
    }
  }
  return (
    <>
      <Header name={data?.profile.display_name} logout={logout} />
      <main className="frame py-7 sm:py-10">
        {error && (
          <div role="alert" className="error mb-5">
            {error}
            <button onClick={reload} className="ml-2 font-semibold underline">
              Refresh
            </button>
          </div>
        )}
        {!data ? (
          !error && <p role="status">Loading checklists…</p>
        ) : guide ? (
          <Report
            guide={guide}
            consolidated={!domain}
            onDirty={setDirty}
            onBack={() => {
              if (canLeave()) {
                setDirty(false)
                setGuide(undefined)
                void reload()
              }
            }}
          />
        ) : domain ? (
          <Tasks
            key={domain.id}
            domain={domain}
            tasks={data.tasks.filter((t) => t.domain_id === domain.id)}
            back={club ? () => select(null) : undefined}
            reload={reload}
            generate={generate}
            generating={generating}
          />
        ) : club ? (
          <Domains data={data} open={select} generate={generate} generating={generating} />
        ) : (
          <p role="alert">No domain is available for this account.</p>
        )}
      </main>
    </>
  )
}

function App() {
  const [user, setUser] = useState<string | null | undefined>(configured ? undefined : null)
  useEffect(() => {
    if (!configured) return
    const { data } = db.auth.onAuthStateChange((_event, session) => setUser(session?.user.id ?? null))
    return () => data.subscription.unsubscribe()
  }, [])
  if (user === undefined)
    return (
      <p className="frame py-10" role="status">
        Loading…
      </p>
    )
  return user ? <Home key={user} /> : <Login />
}
createRoot(document.getElementById('root')!).render(<App />)
