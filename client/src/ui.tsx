import { createContext, useContext, useState, type ReactNode, type ComponentProps } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Slot } from '@radix-ui/react-slot'
import { cva } from 'class-variance-authority'
import { twMerge } from 'tailwind-merge'
import { clsx } from 'clsx'
import { Sun, Moon, Monitor, X, Plus, ChevronRight, ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'
import { colors, human, type Status, type Session, type Row } from '../../shared/model'
import { QueryClient } from '@tanstack/react-query'
import { accessToken, apiOrigin, credentials, forgetSession } from './auth'
export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 30000, refetchOnWindowFocus: false, gcTime: 120000 },
  },
})
export const Current = createContext<Session | null>(null)
export const useSession = () => useContext(Current)!
export const Notify = createContext<(s: string) => void>(() => {})
export class ApiError extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg)
  }
}
export async function request<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  extra: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<T> {
  const account = cache.getQueryData<Session>(['profile'])?.account
  const token = await accessToken()
  const r = await fetch(apiOrigin + '/api/v1/' + path, {
    method,
    credentials,
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: {
      'X-JobTracker': '1',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(account ? { 'X-Workspace': account } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r.status === 401 && account) {
    void forgetSession()
    cache.clear()
    window.dispatchEvent(new Event('signed-out'))
  }
  if (!r.ok) {
    const err = await r.json().catch(() => null)
    throw new ApiError(
      r.status,
      err?.error ||
        (r.status === 429
          ? 'Too many requests. Please wait and retry.'
          : 'Workspace unavailable. Please retry.'),
    )
  }
  const result: T = path === 'export' ? ((await r.blob()) as T) : await r.json()
  if (account && account !== cache.getQueryData<Session>(['profile'])?.account)
    throw new ApiError(401, 'Session changed.')
  return result
}
export function message(e: unknown) {
  return e instanceof ApiError
    ? e.message
    : 'Could not connect. Check your connection and try again.'
}
export function Loading() {
  return (
    <div role="status" aria-label="Loading workspace" className="skeleton">
      <span />
      <span />
      <span />
    </div>
  )
}
export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="empty panel" role="alert">
      <p>{message(error)}</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  )
}
const variants = cva(
  'btn inline-flex items-center justify-center gap-2 font-medium transition-colors',
  {
    variants: {
      variant: { primary: 'primary', outline: 'outline-btn', ghost: 'ghost', danger: 'danger' },
    },
    defaultVariants: { variant: 'primary' },
  },
)
export function Button({
  asChild = false,
  variant,
  className,
  ...props
}: ComponentProps<'button'> & {
  asChild?: boolean
  variant?: 'primary' | 'outline' | 'ghost' | 'danger'
}) {
  const Comp = asChild ? Slot : 'button'
  return <Comp className={twMerge(clsx(variants({ variant }), className))} {...props} />
}
export function Add() {
  return (
    <Button asChild>
      <Link to="/applications/new">
        <Plus />
        Add<span className="add-text">application</span>
      </Link>
    </Button>
  )
}
export function Back() {
  return (
    <Link className="back" to="/applications">
      <ArrowLeft /> Applications
    </Link>
  )
}
export function Theme() {
  const [mode, set] = useState(document.documentElement.dataset.mode)
  return (
    <div role="group" aria-label="Theme" className="theme">
      {(
        [
          ['light', Sun],
          ['dark', Moon],
          ['system', Monitor],
        ] as const
      ).map(([name, Icon]) => (
        <button
          type="button"
          title={name + ' theme'}
          aria-label={name + ' theme'}
          aria-pressed={mode === name}
          key={name}
          onClick={() => {
            set(name)
            window.dispatchEvent(new CustomEvent('theme-change', { detail: name }))
          }}
        >
          <Icon />
        </button>
      ))}
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="modal panel" aria-describedby={undefined}>
          <div className="line">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="icon">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Badge({ status }: { status: Status }) {
  return <span className={'badge ' + colors[status]}>{status}</span>
}
export function Mark({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className={'mark ' + ['purple', 'blue', 'green', 'amber'][name.charCodeAt(0) % 4]}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}
export function Records({ items }: { items: Row[] }) {
  return (
    <div className="records">
      <div className="record caption">
        <span>Company</span>
        <span>Role</span>
        <span>Status</span>
        <span>Applied</span>
      </div>
      {items.map((a) => (
        <Link key={a.id} className="record" to={'/applications/' + a.id}>
          <span className="company">
            <Mark name={a.company} />
            <b>{a.company}</b>
          </span>
          <span className="job">{a.title}</span>
          <Badge status={a.status} />
          <span className="date">{human(a.applied)}</span>
          <ChevronRight />
        </Link>
      ))}
    </div>
  )
}
