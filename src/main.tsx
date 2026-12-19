import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronRight, FileText, LogOut } from 'lucide-react'
import { parseAuthCallback, type AuthFlowKind, type CallbackPayload } from '../shared/auth'
import type { Guide, Workspace } from '../shared/types'
import {
  clearAuthUrl,
  configured,
  consumeAuthCallback,
  db,
  demo,
  getPendingPasswordFlow,
  readWorkspace,
  requestGuide,
  setPendingPasswordFlow,
  UnapprovedAccountError,
} from './data'
import {
  ForgotPasswordView,
  LinkErrorView,
  LoginView,
  SetPasswordView,
  UnapprovedView,
  VerifyLinkView,
} from './Auth'
import Tasks from './Tasks'
import Report from './Report'
import './styles.css'

const initialCallback: CallbackPayload = configured
  ? parseAuthCallback(window.location.href)
  : { kind: 'none' }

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

function Home({ email }: { email: string | null }) {
  const [data, setData] = useState<Workspace>()
  const [chosen, setChosen] = useState<string | null>(null)
  const [guide, setGuide] = useState<Guide>()
  const [dirty, setDirty] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [unapproved, setUnapproved] = useState(false)
  const sequence = useRef(0)
  async function reload() {
    const request = ++sequence.current
    setError('')
    setUnapproved(false)
    try {
      const snapshot = await readWorkspace()
      if (request === sequence.current) setData(snapshot)
    } catch (e) {
      if (request !== sequence.current) return
      if (e instanceof UnapprovedAccountError) setUnapproved(true)
      else setError(e instanceof Error ? e.message : 'Could not load your tasks.')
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
    setPendingPasswordFlow(null)
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) setError('Could not sign out. Check your connection and try again.')
  }
  if (unapproved) {
    return (
      <>
        <Header />
        <UnapprovedView email={email} onLogout={logout} />
      </>
    )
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

type AuthView = 'login' | 'forgot' | 'verify' | 'set_password' | 'link_error'

function App() {
  const [session, setSession] = useState<{ id: string; email: string | null } | null | undefined>(
    configured ? undefined : null,
  )
  const [view, setView] = useState<AuthView>(() => {
    if (initialCallback.kind === 'error') return 'link_error'
    if (initialCallback.kind === 'token_hash') return 'verify'
    if (getPendingPasswordFlow()) return 'set_password'
    return 'login'
  })
  const [flow, setFlow] = useState<AuthFlowKind | null>(() => {
    if (initialCallback.kind !== 'none') return initialCallback.flow
    return getPendingPasswordFlow()
  })
  const [linkError, setLinkError] = useState(() =>
    initialCallback.kind === 'error' ? initialCallback.message : '',
  )
  const [pendingPayload, setPendingPayload] = useState<
    Exclude<CallbackPayload, { kind: 'none' | 'error' }> | null
  >(() => (initialCallback.kind === 'token_hash' ? initialCallback : null))
  const [resolving, setResolving] = useState(
    () => initialCallback.kind === 'pkce' || initialCallback.kind === 'tokens',
  )
  const [verifying, setVerifying] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (!configured) return
    const { data } = db.auth.onAuthStateChange((event, next) => {
      setSession(next ? { id: next.user.id, email: next.user.email ?? null } : null)
      if (event === 'PASSWORD_RECOVERY') {
        setPendingPasswordFlow('recovery')
        setFlow('recovery')
        setView('set_password')
        return
      }
      if (!next) {
        setPendingPasswordFlow(null)
        setView((current) => (current === 'set_password' ? 'login' : current))
        return
      }
      const pending = getPendingPasswordFlow()
      if (pending) {
        setFlow(pending)
        setView('set_password')
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!configured || started.current) return
    started.current = true
    if (initialCallback.kind === 'error') {
      clearAuthUrl()
      return
    }
    if (initialCallback.kind === 'pkce' || initialCallback.kind === 'tokens') {
      clearAuthUrl()
      void consumeAuthCallback(initialCallback)
        .then((res) => {
          setFlow(res.flow)
          setView('set_password')
        })
        .catch((err) => {
          setLinkError(err instanceof Error ? err.message : 'Could not verify this link.')
          setView('link_error')
        })
        .finally(() => setResolving(false))
    }
  }, [])

  async function continueVerify() {
    if (!pendingPayload) return
    setVerifying(true)
    clearAuthUrl()
    try {
      const res = await consumeAuthCallback(pendingPayload)
      setPendingPayload(null)
      setFlow(res.flow)
      setView('set_password')
    } catch (err) {
      setPendingPayload(null)
      setLinkError(err instanceof Error ? err.message : 'Could not verify this link.')
      setView('link_error')
    } finally {
      setVerifying(false)
    }
  }

  function backToLogin() {
    clearAuthUrl()
    setPendingPayload(null)
    setLinkError('')
    setView('login')
  }

  async function cancelPasswordSetup() {
    setPendingPasswordFlow(null)
    clearAuthUrl()
    setView('login')
    await db.auth.signOut({ scope: 'local' })
  }

  if (session === undefined || resolving)
    return (
      <p className="frame py-10" role="status">
        Loading…
      </p>
    )
  if (view === 'verify' && pendingPayload)
    return (
      <>
        <Header />
        <VerifyLinkView
          flow={flow ?? 'recovery'}
          busy={verifying}
          onContinue={continueVerify}
          onCancel={backToLogin}
        />
      </>
    )
  if (view === 'link_error')
    return (
      <>
        <Header />
        <LinkErrorView
          flow={flow}
          message={linkError}
          onForgot={() => {
            clearAuthUrl()
            setLinkError('')
            setView('forgot')
          }}
          onBack={backToLogin}
        />
      </>
    )
  if (view === 'set_password' && session)
    return (
      <>
        <Header />
        <SetPasswordView
          flow={flow ?? 'recovery'}
          email={session.email}
          onComplete={() => {
            setPendingPasswordFlow(null)
            setView('login')
          }}
          onCancel={cancelPasswordSetup}
        />
      </>
    )
  if (view === 'forgot')
    return (
      <>
        <Header />
        <ForgotPasswordView onBack={backToLogin} />
      </>
    )
  return session ? (
    <Home key={session.id} email={session.email} />
  ) : (
    <>
      <Header />
      <LoginView onForgot={() => setView('forgot')} />
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
