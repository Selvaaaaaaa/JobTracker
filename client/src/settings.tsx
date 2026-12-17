import { useState, useContext, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Download, ShieldCheck } from 'lucide-react'
import { profile, type Session, type Profile } from '../../shared/model'
import { Button, Theme, Modal, Notify, cache, message, request, useSession } from './ui'
import { passwordForm, resetDelivery } from './auth'
export function ProfileForm() {
  const s = useSession()
  const notify = useContext(Notify)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    reset,
  } = useForm<Profile>({
    resolver: zodResolver(profile),
    defaultValues: s.profile ?? { timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
  })
  return (
    <form
      className="stack"
      onSubmit={handleSubmit(async (values) => {
        try {
          const result = await request<Session>('profile', s.profile ? 'PATCH' : 'POST', values)
          cache.setQueryData(['profile'], result)
          await cache.invalidateQueries({ queryKey: ['private'] })
          reset(values)
          notify('Profile saved.')
        } catch (e) {
          setError('root', { message: message(e) })
        }
      })}
    >
      <label>
        Email
        <input readOnly value={s.email} />
      </label>
      <label>
        Display name
        <input {...register('displayName')} required />
        <small>{errors.displayName?.message}</small>
      </label>
      <label>
        Username
        <input {...register('username')} autoCapitalize="none" required />
        <small>{errors.username?.message}</small>
      </label>
      <label>
        Timezone
        <input {...register('timeZone')} list="zones" required />
        <datalist id="zones">
          {Intl.supportedValuesOf('timeZone').map((zone) => (
            <option value={zone} key={zone} />
          ))}
        </datalist>
        <small>{errors.timeZone?.message}</small>
      </label>
      {errors.root && <p role="alert">{errors.root.message}</p>}
      <Button disabled={isSubmitting}>{s.profile ? 'Save profile' : 'Open workspace'}</Button>
    </form>
  )
}
export function AccountDeletion({
  pending = false,
  onSignOut,
}: {
  pending?: boolean
  onSignOut: () => void
}) {
  const s = useSession()
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        const confirm = new FormData(e.currentTarget).get('confirm')
        if (confirm !== s.email) {
          setError('Enter your account email.')
          return
        }
        wait(true)
        setError('')
        try {
          await request('account', 'DELETE', { confirm })
          onSignOut()
        } catch (cause) {
          setError(message(cause))
        } finally {
          wait(false)
        }
      }}
    >
      <p>
        {pending
          ? 'Confirm your email to resume cleanup.'
          : 'This permanently removes your profile, applications and history. Export a copy first.'}
      </p>
      <p>Deletion requires a sign-in within the last five minutes.</p>
      <label>
        Confirm your email
        <input type="email" name="confirm" required autoComplete="email" />
      </label>
      {error && <p role="alert">{error}</p>}
      <Button variant="outline" type="button" disabled={busy} onClick={onSignOut}>
        Sign out and verify again
      </Button>
      <Button variant="danger" disabled={busy}>
        {pending ? 'Resume deletion' : 'Delete my account'}
      </Button>
    </form>
  )
}
export function Settings({
  logout,
  legal,
  onSignOut,
}: {
  logout: ReactNode
  legal: ReactNode
  onSignOut: () => void
}) {
  const [modal, open] = useState(false),
    [busy, wait] = useState(false),
    [error, setError] = useState('')
  const [resetSent, setResetSent] = useState(false)
  const notify = useContext(Notify)
  async function run(fn: () => Promise<void>) {
    wait(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="heading">
        <h1>Settings</h1>
        {logout}
      </div>
      <div className="settings">
        <section className="panel stack">
          <h2>Profile</h2>
          <ProfileForm />
        </section>
        <div className="stack">
          <section className="panel stack">
            <h2>Appearance</h2>
            <Theme />
          </section>
          <section className="panel stack">
            <h2>Account security</h2>
            <p>
              {passwordForm
                ? 'Receive a code in the local development mailbox.'
                : 'Receive a verification code by email.'}
            </p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request('password-reset', 'POST', {})
                  setResetSent(true)
                  notify(resetDelivery)
                })
              }
            >
              <ShieldCheck /> {resetSent ? 'Send a new code' : 'Reset password'}
            </Button>
            {resetSent && (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault()
                  const data = new FormData(event.currentTarget)
                  void run(async () => {
                    await request('password-reset', 'POST', {
                      code: data.get('code'),
                      password: data.get('password'),
                    })
                    onSignOut()
                  })
                }}
              >
                <label>
                  Verification code
                  <input
                    name="code"
                    required
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    autoComplete="one-time-code"
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={12}
                    maxLength={256}
                    autoComplete="new-password"
                  />
                </label>
                <Button disabled={busy}>Update password</Button>
              </form>
            )}
          </section>
          <section className="panel stack">
            <h2>Data and privacy</h2>
            <p>Your export contains private notes and recruiter details. Store it securely.</p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const parts: string[] = []
                  let cursor: string | undefined
                  do {
                    const page: { text: string; cursor?: string } = await request(
                      'export/page',
                      'POST',
                      cursor ? { cursor } : {},
                    )
                    if (page.cursor && page.cursor === cursor) throw Error('Export did not advance')
                    parts.push(page.text)
                    cursor = page.cursor
                  } while (cursor)
                  const blob = new Blob(parts, { type: 'text/csv;charset=utf-8' })
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(blob)
                  a.download = 'jobtracker.csv'
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
                  notify('Export ready.')
                })
              }
            >
              <Download /> Export CSV
            </Button>
            {legal}
            <button
              className="destructive"
              onClick={() => {
                setError('')
                open(true)
              }}
            >
              Delete account
            </button>
          </section>
          {error && !modal && <p role="alert">{error}</p>}
        </div>
      </div>
      {modal && (
        <Modal
          title="Delete account?"
          close={() => {
            if (!busy) {
              open(false)
              setError('')
            }
          }}
        >
          <AccountDeletion onSignOut={onSignOut} />
        </Modal>
      )}
    </>
  )
}
