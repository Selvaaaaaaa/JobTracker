import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarDays, Mail, ChevronRight } from 'lucide-react'
import { Add, Loading, Problem, Records, request, useSession } from './ui'
import { Trend, Bars } from './charts'
import { human } from '../../shared/model'
import type { Dashboard } from '../../shared/metrics'
export default function Home() {
  const s = useSession()
  const q = useQuery({
    queryKey: ['private', s.account, 'dashboard'],
    queryFn: ({ signal }) => request<Dashboard>('dashboard', 'GET', undefined, {}, signal),
  })
  if (q.error) return <Problem error={q.error} retry={q.refetch} />
  const d = q.data
  if (!d) return <Loading />
  return (
    <>
      <div className="heading">
        <div className="flex items-baseline gap-4">
          <h1>Dashboard</h1>
          <span className="today">{human(d.day)}</span>
        </div>
        {d.total > 0 && <Add />}
      </div>
      {!d.total ? (
        <div className="panel empty">
          <img width="40" alt="" src="/app/mark.svg" />
          <h2>Your application tracker is ready</h2>
          <p>Add your first application to start organizing your job search.</p>
          <Add />
        </div>
      ) : (
        <div className="dash">
          <section className="stats panel">
            {(
              [
                ['Total applications', d.total, 'All'],
                ['Pending', d.pending, 'Pending'],
                ['Upcoming interviews', d.interviews, 'Interviews'],
                ['Offers received', d.offers, 'Offers'],
              ] as const
            ).map(([label, num, group], i) => (
              <Link to="/applications" state={{ group }} key={label}>
                <span>{label}</span>
                <strong>{num}</strong>
                {!i && (
                  <small>
                    {d.jobs} jobs · {d.internships} internships
                  </small>
                )}
              </Link>
            ))}
          </section>
          <div className="duo">
            <Trend data={d} end={d.day} />
            <section className="panel agenda">
              <h2>Up next</h2>
              <div>
                {!d.agenda.length && <p>No interviews or follow-ups scheduled.</p>}
                {d.agenda.map((a) => (
                  <Link key={a.kind + a.id} to={'/applications/' + a.id}>
                    <div className="tile">
                      <small>{human(a.date, true).split(' ')[1]}</small>
                      {a.date.slice(-2)}
                    </div>
                    {a.kind === 'Interview' ? <CalendarDays /> : <Mail />}
                    <div>
                      <b>
                        {a.kind} · {a.company}
                      </b>
                      <p>
                        {a.title}
                        {a.date < d.day && <span className="destructive"> · Overdue</span>}
                      </p>
                    </div>
                    <ChevronRight />
                  </Link>
                ))}
              </div>
            </section>
          </div>
          <section className="panel">
            <div className="line">
              <h2>Recent applications</h2>
              <Link className="inline-flex items-center gap-1" to="/applications">
                View all <ArrowRight />
              </Link>
            </div>
            <Records items={d.recent} />
          </section>
          <div className="duo">
            <Bars title="Status distribution" rows={d.distribution} total={d.total} status />
            <section className="panel stack">
              <h2>Application summary</h2>
              {(
                [
                  ['This month', d.thisMonth],
                  ['Shortlisted', d.distribution.find((r) => r.name === 'Shortlisted')?.count ?? 0],
                  ['Rejected', d.distribution.find((r) => r.name === 'Rejected')?.count ?? 0],
                  ['Jobs', d.jobs],
                  ['Internships', d.internships],
                ] as const
              ).map(([group, n]) => (
                <Link className="line" key={group} to="/applications" state={{ group }}>
                  {group}
                  <b>{n}</b>
                </Link>
              ))}
            </section>
          </div>
        </div>
      )}
    </>
  )
}
