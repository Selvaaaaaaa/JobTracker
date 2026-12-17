import '@fontsource-variable/inter'
import './style.css'
import { lazy, Suspense, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  createHashRouter,
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  useParams,
  useLocation,
} from 'react-router-dom'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  LayoutDashboard,
  BriefcaseBusiness,
  ChartColumn,
  Settings as Gear,
  LogOut,
  PanelLeft,
  ChevronDown,
} from 'lucide-react'
import {
  cache,
  request,
  Current,
  Notify,
  Theme,
  Loading,
  Problem,
  Button,
  ApiError,
  message,
} from './ui'
import type { Session } from '../../shared/model'
import { forgetSession, initializeSession, passwordForm, signIn, signOut } from './auth'
const Settings = lazy(() => import('./settings').then((m) => ({ default: m.Settings })))
const AccountDeletion = lazy(() =>
  import('./settings').then((m) => ({ default: m.AccountDeletion })),
)
const ProfileForm = lazy(() => import('./settings').then((m) => ({ default: m.ProfileForm })))
const Dashboard = lazy(() => import('./dashboard'))
const Analytics = lazy(() => import('./analytics'))
const Applications = lazy(() => import('./applications'))
const Editor = lazy(() => import('./editor'))
const Details = lazy(() => import('./details'))
const channel =
  typeof BroadcastChannel === 'function' ? new BroadcastChannel('jobtracker-session') : null
const links = [
  ['/', 'Dashboard', LayoutDashboard],
  ['/applications', 'Applications', BriefcaseBusiness],
  ['/analytics', 'Analytics', ChartColumn],
  ['/settings', 'Settings', Gear],
] as const
function Brand() {
  return (
    <div className="brand">
      <img src="/app/mark.svg" width="28" height="28" alt="" />
      JobTracker
    </div>
  )
}
async function logout() {
  cache.clear()
  channel?.postMessage('logout')
  window.dispatchEvent(new Event('signed-out'))
  try {
    await signOut()
  } catch {
    window.dispatchEvent(new Event('logout-error'))
  }
}
let callbackFailed = false
function Login({ warning, denied = false }: { warning: boolean; denied?: boolean }) {
  const [failed, set] = useState(false)
  const [busy, setBusy] = useState(false)
  async function signin(email?: string, password?: string) {
    set(false)
    setBusy(true)
    try {
      await signIn(email, password)
    } catch {
      set(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="center">
      <div className="auth panel">
        <Brand />
        <h1>{denied ? 'Access denied' : 'Welcome back'}</h1>
        <p>
          {passwordForm
            ? 'Sign in with a local test account.'
            : denied
              ? 'Check your invitation and email verification, or sign in again.'
              : 'Sign in with the email address from your JobTracker invitation.'}
        </p>
        {passwordForm ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const fields = new FormData(e.currentTarget)
              void signin(String(fields.get('email')), String(fields.get('password')))
            }}
          >
            <label>
              Email
              <input type="email" name="email" maxLength={254} autoComplete="username" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                maxLength={256}
                autoComplete="current-password"
                required
              />
            </label>
            <Button disabled={busy}>Sign in</Button>
          </form>
        ) : (
          <Button disabled={busy} onClick={() => void signin()}>
            Continue with email
          </Button>
        )}
        {denied && <Button onClick={logout}>Sign out</Button>}
        {!passwordForm && <small>You can reset your password on the sign-in page.</small>}
        {failed && (
          <p role="alert">
            {passwordForm
              ? 'Check your test credentials and try again.'
              : 'Sign-in is unavailable. Try again later.'}
          </p>
        )}
        {callbackFailed && <p role="alert">Sign-in did not complete. Try again.</p>}
        {warning && (
          <>
            <p role="alert">Workspace cleared. Sign-out could not be confirmed.</p>
            <Button onClick={logout}>Retry sign out</Button>
          </>
        )}
        <LegalLinks />
        <Theme />
      </div>
    </main>
  )
}
function LegalLinks() {
  return (
    <div className="flex gap-4 text-sm">
      <Link to="/privacy">Privacy</Link>
      <Link to="/terms">Terms</Link>
    </div>
  )
}
function Legal() {
  const privacy = useLocation().pathname === '/privacy'
  return (
    <main className="reading">
      <Brand />
      <h1>{privacy ? 'Privacy policy' : 'Terms of use'}</h1>
      {privacy ? (
        <>
          <p>
            JobTracker uses Amazon Cognito to manage your login. JobTracker stores your profile,
            applications and their history. Workspace records are used to display your tracker,
            calculate personal statistics and produce your requested exports.
          </p>
          <p>
            Your device remembers your theme. Your workspace session is held in this browser tab.
            Operational logs can include your user ID, request paths and timestamps. Keep exported
            files private.
          </p>
          <p>
            Use Settings to manage your profile and export data. Deletion is subject to identity
            verification and provider retention periods. During development, use synthetic data
            only.
          </p>
        </>
      ) : (
        <>
          <p>
            Use JobTracker for your own application records. Only enter information you are
            permitted to store. Keep your credentials private and avoid storing passwords or
            identity documents in notes.
          </p>
          <p>
            JobTracker does not submit applications or send follow-ups. Verify dates with employers
            and keep a secure export of important records. Availability depends on provider quotas.
          </p>
        </>
      )}
      <Link to="/">Return to JobTracker</Link>
    </main>
  )
}
function Workspace() {
  // Legal pages are outside the private shell. Reverify on return, even via Back.
  useEffect(() => () => cache.clear(), [])
  const [collapsed, collapse] = useState(false)
  const [notice, notify] = useState('')
  const [signedOut, setOut] = useState(false)
  const [warning, warn] = useState(false)
  const [cleaning, setCleaning] = useState(false)
  const loc = useLocation()
  const q = useQuery({
    queryKey: ['profile'],
    queryFn: ({ signal }) => request<Session>('profile', 'GET', undefined, {}, signal),
    enabled: !signedOut,
    staleTime: Infinity,
  })
  useEffect(() => {
    function clear() {
      document.documentElement.classList.remove('locked')
      cache.clear()
      setOut(true)
      notify('')
    }
    function failed() {
      warn(true)
    }
    function clearOtherTab() {
      void forgetSession()
      clear()
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) location.reload()
    }
    function check() {
      if (document.hidden) {
        document.documentElement.classList.add('locked')
        return
      }
      if (!signedOut && cache.getQueryData(['profile'])) {
        const old = cache.getQueryData<Session>(['profile'])!
        request<Session>('profile')
          .then((s) => {
            if (s.account !== old.account || (!old.deleting && s.deleting)) clearOtherTab()
            else if (s.cleanupPending !== old.cleanupPending) cache.setQueryData(['profile'], s)
          })
          .catch(clear)
          .finally(() => {
            if (!document.hidden) document.documentElement.classList.remove('locked')
          })
      } else document.documentElement.classList.remove('locked')
    }
    window.addEventListener('signed-out', clear)
    window.addEventListener('logout-error', failed)
    channel?.addEventListener('message', clearOtherTab)
    window.addEventListener('pageshow', restore)
    document.addEventListener('visibilitychange', check)
    return () => {
      document.documentElement.classList.remove('locked')
      window.removeEventListener('signed-out', clear)
      window.removeEventListener('logout-error', failed)
      channel?.removeEventListener('message', clearOtherTab)
      window.removeEventListener('pageshow', restore)
      document.removeEventListener('visibilitychange', check)
    }
  }, [signedOut])
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(''), 3500)
      return () => clearTimeout(timer)
    }
  }, [notice])
  useEffect(() => {
    window.scrollTo(0, 0)
    document.getElementById('content')?.focus()
  }, [loc.pathname])
  if (signedOut || (q.error instanceof ApiError && q.error.status === 401))
    return <Login warning={warning} />
  if (q.error instanceof ApiError && q.error.status === 403)
    return <Login warning={warning} denied />
  if (q.error)
    return (
      <main className="center">
        <Problem error={q.error} retry={q.refetch} />
      </main>
    )
  if (!q.data) return <Loading />
  const p = q.data.profile
  return (
    <Current.Provider value={q.data}>
      <Notify.Provider value={notify}>
        {q.data.deleting ? (
          <main className="center">
            <div className="auth panel">
              <Brand />
              <h1>Account deletion in progress</h1>
              <Suspense fallback={<Loading />}>
                <AccountDeletion pending onSignOut={logout} />
              </Suspense>
            </div>
          </main>
        ) : !p ? (
          <main className="center">
            <div className="auth panel">
              <Brand />
              <h1>Set up your workspace</h1>
              <Suspense fallback={<Loading />}>
                <ProfileForm />
              </Suspense>
              <Button variant="ghost" onClick={logout}>
                Sign out
              </Button>
            </div>
          </main>
        ) : (
          <div
            className={
              'shell ' +
              (collapsed ? 'compact ' : '') +
              (loc.pathname.startsWith('/applications/') ? 'focused' : '')
            }
          >
            <a
              className="skip"
              href="#content"
              onClick={(e) => {
                e.preventDefault()
                document.getElementById('content')?.focus()
              }}
            >
              Skip to content
            </a>
            <aside>
              <div className="line">
                <Brand />
                <button
                  className="icon rail-toggle"
                  aria-label="Toggle sidebar"
                  onClick={() => collapse(!collapsed)}
                >
                  <PanelLeft />
                </button>
              </div>
              <nav aria-label="Workspace">
                {links.map(([path, label, Icon]) => (
                  <NavLink to={path} key={path} title={label} aria-label={label}>
                    <Icon />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </nav>
              <div className="foot">
                <Theme />
                <Link className="person" to="/settings" title="Profile">
                  <span className="avatar">
                    {p.displayName
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join('')
                      .toUpperCase()}
                  </span>
                  <b>{p.displayName}</b>
                  <ChevronDown />
                </Link>
              </div>
            </aside>
            <main id="content" tabIndex={-1}>
              <header className="phone">
                <Brand />
                <Link to="/settings" aria-label="Profile" className="avatar">
                  {p.displayName[0].toUpperCase()}
                </Link>
              </header>
              {q.data.cleanupPending && (
                <div className="panel stack mb-4">
                  <p>A deleted application is hidden. Its history cleanup is pending.</p>
                  <Button
                    variant="outline"
                    disabled={cleaning}
                    onClick={async () => {
                      setCleaning(true)
                      try {
                        const result = await request<{ pending: boolean }>('cleanup', 'POST')
                        await q.refetch()
                        notify(
                          result.pending
                            ? 'Cleanup is still in progress.'
                            : 'Deletion cleanup complete.',
                        )
                      } catch (error) {
                        notify(message(error))
                      } finally {
                        setCleaning(false)
                      }
                    }}
                  >
                    Resume deletion cleanup
                  </Button>
                </div>
              )}
              <Suspense fallback={<Loading />}>
                <Outlet />
              </Suspense>
            </main>
          </div>
        )}
        {notice && (
          <div role="status" className="toast">
            {notice}
          </div>
        )}
      </Notify.Provider>
    </Current.Provider>
  )
}
const router = createHashRouter([
  { path: '/privacy', element: <Legal /> },
  { path: '/terms', element: <Legal /> },
  {
    element: <Workspace />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'applications', element: <Applications /> },
      { path: 'applications/new', element: <Editor /> },
      { path: 'applications/:id/edit', element: <Edit /> },
      { path: 'applications/:id', element: <Details /> },
      { path: 'analytics', element: <Analytics /> },
      {
        path: 'settings',
        element: (
          <Settings
            onSignOut={logout}
            logout={
              <Button variant="outline" onClick={logout}>
                <LogOut /> Sign out
              </Button>
            }
            legal={<LegalLinks />}
          />
        ),
      },
      {
        path: '*',
        element: (
          <div className="empty">
            <h1>Page not found</h1>
            <Link to="/">Back to Dashboard</Link>
          </div>
        ),
      },
    ],
  },
])
function Edit() {
  return <Editor id={useParams().id} />
}
void initializeSession()
  .catch(() => {
    callbackFailed = true
  })
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <QueryClientProvider client={cache}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
  })
