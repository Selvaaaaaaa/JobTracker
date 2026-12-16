import { useState, useEffect, useRef } from 'react'
import { useLocation, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Search as Magnify, SlidersHorizontal, X } from 'lucide-react'
import {
  initial,
  type Search,
  groups,
  sorts,
  modes,
  types,
  priorities,
  statuses,
  type Page,
} from '../../shared/model'
import { request, Button, Add, Loading, Modal, Problem, Records, useSession } from './ui'

export default function Applications() {
  const s = useSession(),
    loc = useLocation()
  const [q, set] = useState<Search>({
    ...initial,
    group: groups.includes(loc.state?.group) ? loc.state.group : 'All',
  })
  const [term, type] = useState('')
  const [draft, open] = useState<Search | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const t = setTimeout(() => set((v) => (v.term === term ? v : { ...v, term, page: 1 })), 250)
    return () => clearTimeout(t)
  }, [term])
  useEffect(() => {
    function focus(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', focus)
    return () => document.removeEventListener('keydown', focus)
  }, [])
  const result = useQuery({
    queryKey: ['private', s.account, 'applications', q],
    queryFn: ({ signal }) => request<Page>('applications/search', 'POST', q, {}, signal),
  })
  const filters = (
    ['status', 'type', 'mode', 'priority', 'platform', 'start', 'end'] as const
  ).filter((k) => q[k])
  function update(fields: Partial<Search>) {
    set({ ...q, page: 1, ...fields })
  }
  function clear() {
    set(initial)
    type('')
  }
  const items = result.data
  return (
    <>
      <div className="heading">
        <h1>Applications</h1>
        <Add />
      </div>
      <div className="toolbar">
        <label className="search">
          <Magnify />
          <input
            type="search"
            aria-label="Search company or role"
            placeholder="Search company or role"
            value={term}
            ref={input}
            maxLength={150}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <Button variant="outline" onClick={() => open(q)}>
          <SlidersHorizontal /> Filters{filters.length ? ' (' + filters.length + ')' : ''}
        </Button>
        <select
          aria-label="Sort applications"
          value={q.sort}
          onChange={(e) => update({ sort: e.target.value as Search['sort'] })}
        >
          {sorts.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </div>
      <div className="tabs">
        {groups
          .filter((g, i) => i < 5 || g === q.group)
          .map((g) => (
            <button key={g} aria-pressed={q.group === g} onClick={() => update({ group: g })}>
              {g}
            </button>
          ))}
      </div>
      {!!filters.length && (
        <div className="flex flex-wrap gap-2 mb-4">
          {filters.map((k) => (
            <Button variant="outline" key={k} onClick={() => update({ [k]: '' })}>
              {k} · {q[k]} <X />
            </Button>
          ))}
          <Button variant="ghost" onClick={clear}>
            Clear all
          </Button>
        </div>
      )}
      {result.error ? (
        <Problem error={result.error} retry={result.refetch} />
      ) : !items ? (
        <Loading />
      ) : items.items.length ? (
        <section className="panel">
          <Records items={items.items} />
          <div className="line pager">
            <span>
              {(q.page - 1) * 20 + 1}–{(q.page - 1) * 20 + items.items.length} of {items.total}
            </span>
            <div className="flex gap-2">
              <Button
                disabled={q.page === 1}
                variant="outline"
                onClick={() => update({ page: q.page - 1 })}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={q.page * 20 >= items.total}
                onClick={() => update({ page: q.page + 1 })}
              >
                Next
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <div className="empty panel">
          {q.group !== 'All' || term || filters.length || q.page > 1 ? (
            <>
              <h2>No matching applications</h2>
              <p>Try another company name or adjust your filters.</p>
              <Button onClick={clear}>Clear filters</Button>
            </>
          ) : (
            <>
              <h2>No applications yet</h2>
              <Button asChild>
                <Link to="/applications/new">Add your first application</Link>
              </Button>
            </>
          )}
        </div>
      )}
      {draft && (
        <Modal title="Filter applications" close={() => open(null)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              update({ ...draft, term, page: 1 })
              open(null)
            }}
          >
            {(
              [
                ['status', 'Status', statuses],
                ['type', 'Employment type', types],
                ['mode', 'Work mode', modes],
                ['priority', 'Priority', priorities],
              ] as const
            ).map(([key, label, options]) => (
              <label key={key}>
                {label}
                <select
                  value={draft[key]}
                  onChange={(e) => open({ ...draft, [key]: e.target.value })}
                >
                  <option value="">Any</option>
                  {options.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Application platform
              <input
                maxLength={150}
                value={draft.platform}
                onChange={(e) => open({ ...draft, platform: e.target.value })}
              />
            </label>
            <div className="fields">
              <label>
                Applied from
                <input
                  type="date"
                  value={draft.start}
                  onChange={(e) => open({ ...draft, start: e.target.value })}
                />
              </label>
              <label>
                Applied through
                <input
                  type="date"
                  min={draft.start}
                  value={draft.end}
                  onChange={(e) => open({ ...draft, end: e.target.value })}
                />
              </label>
            </div>
            <div className="actions">
              <Button
                type="button"
                variant="ghost"
                onClick={() => open({ ...initial, group: q.group })}
              >
                Reset
              </Button>
              <Button>Apply filters</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
