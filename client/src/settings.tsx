import { useState, useContext, type ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Download, ShieldCheck } from 'lucide-react'
import { profile, type Session, type Profile } from '../../shared/model'
import { Button, Theme, Modal, Notify, cache, message, request, useSession } from './ui'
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
export function Settings({ logout, legal }: { logout: ReactNode; legal: ReactNode }) {
  const [modal, open] = useState(false),
    [busy, wait] = useState(false),
    [error, setError] = useState('')
  const s = useSession(),
    notify = useContext(Notify)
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
            <p>Get a secure password reset link by email.</p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await request('password-reset', 'POST', {})
                  notify('Check your email for a reset link.')
                })
              }
            >
              <ShieldCheck /> Reset password
            </Button>
          </section>
          <section className="panel stack">
            <h2>Data and privacy</h2>
            <p>Your export contains private notes and recruiter details. Store it securely.</p>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const blob = await request<Blob>('export')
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
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const confirm = new FormData(e.currentTarget).get('confirm')
              void run(async () => {
                if (confirm !== s.email) {
                  setError('Enter your account email.')
                  return
                }
                await request('account', 'DELETE', { confirm })
                window.dispatchEvent(new Event('signed-out'))
              })
            }}
          >
            <p>
              This permanently removes your profile, applications and history. Export a copy first.
              A fresh verified sign-in is required.
            </p>
            <label>
              Confirm your email
              <input type="email" name="confirm" required />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button variant="danger" disabled={busy}>
              Delete my account
            </Button>
          </form>
        </Modal>
      )}
    </>
  )
}
