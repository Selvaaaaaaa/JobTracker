import { useRef, useState, useEffect, useContext } from 'react'
import { useBlocker, useNavigate } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  entry,
  type Application,
  type Entry,
  blank,
  today,
  types,
  modes,
  statuses,
  priorities,
} from '../../shared/model'
import {
  Button,
  Notify,
  Modal,
  Loading,
  Problem,
  Back,
  request,
  message,
  useSession,
  cache,
} from './ui'
import { useApplication } from './details'
export default function Editor({ id }: { id?: string }) {
  const q = useApplication(id)
  if (id && q.error) return <Problem error={q.error} retry={q.refetch} />
  if (id && !q.data) return <Loading />
  return <Form key={id} item={q.data} />
}
function Form({ item }: { item?: Application }) {
  const [original] = useState(item)
  const [key] = useState(() => crypto.randomUUID())
  const saved = useRef(false)
  const day = today(useSession().profile!.timeZone)
  const nav = useNavigate(),
    notify = useContext(Notify)
  const defaults = blank(day)
  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { isDirty, isSubmitting, errors },
  } = useForm<Entry>({
    resolver: zodResolver(entry),
    defaultValues: original
      ? Object.fromEntries(Object.keys(defaults).map((k) => [k, original[k as keyof Entry]]))
      : defaults,
  })
  const blocker = useBlocker(() => !saved.current && (isDirty || isSubmitting))
  useEffect(() => {
    function before(e: BeforeUnloadEvent) {
      if (isDirty && !saved.current) e.preventDefault()
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [isDirty])
  function input(
    name: keyof Entry,
    label: string,
    type = 'text',
    options?: readonly string[],
    required = false,
  ) {
    const props = register(name)
    return (
      <label>
        {label}
        {options ? (
          <select {...props}>
            {!required && <option value="">Not specified</option>}
            {options.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        ) : (
          <input
            type={type}
            required={required}
            max={name === 'applied' ? day : undefined}
            {...props}
          />
        )}
        {errors[name] && <small role="alert">{errors[name].message}</small>}
      </label>
    )
  }
  async function save(data: Entry) {
    try {
      const { id } = original
        ? await request<{ id: string }>('applications/' + original.id, 'PATCH', data, {
            'If-Match': String(original.version),
          })
        : await request<{ id: string }>('applications', 'POST', data, { 'Idempotency-Key': key })
      saved.current = true
      await cache.invalidateQueries({ queryKey: ['private'] })
      notify(original ? 'Changes saved.' : 'Application added.')
      nav('/applications/' + id, { replace: true })
    } catch (e) {
      setError('root', { message: message(e) })
    }
  }
  return (
    <div className="editor">
      <Back />
      <h1>{original ? 'Edit' : 'Add'} application</h1>
      <form
        className="panel"
        onSubmit={handleSubmit(save, () =>
          document
            .querySelectorAll<HTMLDetailsElement>('form details')
            .forEach((d) => (d.open = true)),
        )}
        onInvalid={(e) => {
          const d = (e.target as HTMLElement).closest('details')
          if (d) d.open = true
        }}
      >
        <h2>Application details</h2>
        <div className="fields">
          {input('company', 'Company name', 'text', undefined, true)}
          {input('title', 'Job title', 'text', undefined, true)}
          {input('type', 'Employment type', 'text', types, true)}
          {input('applied', 'Application date', 'date', undefined, true)}
          {input('status', 'Application status', 'text', statuses, true)}
        </div>
        <details>
          <summary>Job information</summary>
          <div className="fields">
            {input('mode', 'Work mode', 'text', modes, true)}
            {input('location', 'Location')}
            {input('platform', 'Application platform')}
            {input('url', 'Job posting URL (HTTPS)', 'url')}
            {input('compensation', 'Salary or stipend')}
          </div>
        </details>
        <details>
          <summary>Recruiter information</summary>
          <div className="fields">
            {input('recruiter', 'Recruiter name')}
            {input('email', 'Recruiter email', 'email')}
          </div>
        </details>
        <details open={watch('status') === 'Interview Scheduled'}>
          <summary>Schedule and priority</summary>
          <div className="fields">
            {input('interview', 'Interview date', 'date')}
            {input('followUp', 'Follow-up date', 'date')}
            {input('priority', 'Priority', 'text', priorities)}
          </div>
        </details>
        <details>
          <summary>Notes</summary>
          <label>
            Personal notes
            <textarea maxLength={3000} rows={5} {...register('notes')} />
          </label>
        </details>
        {errors.root && <p role="alert">{errors.root.message}</p>}
        <div className="actions">
          <Button
            variant="ghost"
            type="button"
            disabled={isSubmitting}
            onClick={() => nav(original ? '/applications/' + original.id : '/applications')}
          >
            Cancel
          </Button>
          <Button disabled={isSubmitting}>
            {isSubmitting ? 'Saving…' : original ? 'Save changes' : 'Save application'}
          </Button>
        </div>
      </form>
      {blocker.state === 'blocked' && (
        <Modal title={isSubmitting ? 'Saving changes' : 'Discard changes?'} close={blocker.reset}>
          <p>
            {isSubmitting ? 'Wait for the save to finish.' : 'You will lose unsaved information.'}
          </p>
          <div className="actions">
            <Button onClick={blocker.reset}>Stay</Button>
            {!isSubmitting && (
              <Button variant="danger" onClick={blocker.proceed}>
                Discard
              </Button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
