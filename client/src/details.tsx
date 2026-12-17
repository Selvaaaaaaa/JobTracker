import { useContext, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { CalendarDays, Pencil, Trash2 } from 'lucide-react'
import { human, statuses, type Application } from '../../shared/model'
import {
  ApiError,
  Back,
  Button,
  Notify,
  Modal,
  Loading,
  Problem,
  request,
  message,
  useSession,
  cache,
  Mark,
  Badge,
} from './ui'
export function useApplication(id?: string) {
  const s = useSession()
  return useQuery({
    queryKey: ['private', s.account, 'record', id],
    enabled: !!id,
    queryFn: ({ signal }) =>
      request<Application>(
        'applications/' + encodeURIComponent(id ?? ''),
        'GET',
        undefined,
        {},
        signal,
      ),
  })
}
export default function Details() {
  const q = useApplication(useParams().id),
    zone = useSession().profile!.timeZone
  const [modal, open] = useState<'delete' | 'status' | null>(null)
  const [busy, wait] = useState(false),
    [error, setError] = useState('')
  const notify = useContext(Notify),
    nav = useNavigate()
  if (q.error instanceof ApiError && q.error.status === 404)
    return (
      <>
        <Back />
        <h1>Application not found</h1>
      </>
    )
  if (q.error) return <Problem error={q.error} retry={q.refetch} />
  const a = q.data
  if (!a) return <Loading />
  const path = '/applications/' + a.id
  const del = modal === 'delete'
  const time = (value: string) =>
    new Date(value).toLocaleString('en-GB', {
      timeZone: zone,
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  const fields = [
    ['Applied', human(a.applied)],
    ['Employment', a.type],
    ['Work mode', a.mode],
    ['Location', a.location],
    ['Platform', a.platform],
    ['Salary or stipend', a.compensation],
    ['Priority', a.priority],
    ['Recruiter', a.recruiter],
    ['Email', a.email],
    ['Created', time(a.created)],
    ['Updated', time(a.updated)],
  ]
  return (
    <>
      <div className="line mb-6">
        <Back />
        <Button variant="ghost" asChild>
          <Link to={path + '/edit'}>
            <Pencil /> Edit
          </Link>
        </Button>
      </div>
      <div className="heading details-title">
        <div className="flex gap-4 items-center min-w-0">
          <Mark name={a.company} />
          <div>
            <h1>{a.company}</h1>
            <p>{a.title}</p>
          </div>
        </div>
        <div className="actions">
          <Badge status={a.status} />
          <Button className="update" onClick={() => open('status')}>
            Update status
          </Button>
        </div>
      </div>
      <div className="duo detail">
        <div className="stack">
          {(a.interview || a.followUp) && (
            <section className="panel schedule stack">
              {a.interview && (
                <div className="flex gap-3 items-center">
                  <CalendarDays />
                  <div>
                    <b>Interview</b>
                    <p>{human(a.interview)}</p>
                  </div>
                </div>
              )}
              {a.followUp && (
                <div className="flex gap-3 items-center">
                  <CalendarDays />
                  <div>
                    <b>Follow-up</b>
                    <p>{human(a.followUp)}</p>
                  </div>
                </div>
              )}
            </section>
          )}
          <section className="panel stack">
            <h2>Details</h2>
            <dl>
              {fields
                .filter(([, value]) => value)
                .map(([label, value]) => (
                  <div className="line" key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
            </dl>
            {a.url && /^https:\/\//i.test(a.url) && (
              <a target="_blank" rel="noopener noreferrer" href={a.url}>
                Open job posting ↗
              </a>
            )}
          </section>
          {a.notes && (
            <section className="panel stack">
              <h2>Notes</h2>
              <p className="whitespace-pre-wrap">{a.notes}</p>
            </section>
          )}
        </div>
        <section className="panel stack">
          <h2>Status history</h2>
          <ol>
            {a.history
              .slice()
              .reverse()
              .map((e, i) => (
                <li key={i} className="event">
                  <Badge status={e.to} />
                  <small>{time(e.at)}</small>
                  {e.note.trim() && <p>{e.note}</p>}
                </li>
              ))}
          </ol>
        </section>
      </div>
      <Button className="destructive mt-6" variant="ghost" onClick={() => open('delete')}>
        <Trash2 /> Delete application
      </Button>
      {modal && (
        <Modal
          title={del ? 'Delete application?' : 'Update status'}
          close={() => {
            if (!busy) {
              open(null)
              setError('')
            }
          }}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const data = Object.fromEntries(new FormData(e.currentTarget))
              wait(true)
              setError('')
              try {
                await request(
                  'applications/' + a.id + (del ? '' : '/status'),
                  del ? 'DELETE' : 'PATCH',
                  del ? undefined : data,
                  { 'If-Match': String(a.version) },
                )
                open(null)
                if (del) nav('/applications', { replace: true })
                await cache.invalidateQueries({ queryKey: ['private'] })
                notify(del ? 'Application deleted.' : 'Status updated.')
              } catch (e) {
                setError(message(e))
              } finally {
                wait(false)
                if (del) void cache.invalidateQueries({ queryKey: ['profile'] })
              }
            }}
          >
            {del ? (
              <p>
                This removes {a.title} at {a.company} and the entire status history. This cannot be
                undone.
              </p>
            ) : (
              <>
                <p>Current status · {a.status}</p>
                <label>
                  New status
                  <select required name="status" defaultValue="">
                    <option disabled value="">
                      Select status
                    </option>
                    {statuses
                      .filter((s) => s !== a.status)
                      .map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                  </select>
                </label>
                <label>
                  Notes (optional)
                  <textarea rows={3} maxLength={500} name="note" />
                </label>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="actions">
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  open(null)
                  setError('')
                }}
              >
                Cancel
              </Button>
              <Button disabled={busy} variant={del ? 'danger' : 'primary'}>
                {del ? 'Delete' : 'Update status'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
