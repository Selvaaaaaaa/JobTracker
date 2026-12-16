import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loading, Problem, request, useSession } from './ui'
import { today } from '../../shared/model'
import type { Metrics } from '../../shared/metrics'
import { Trend, Bars } from './charts'
export default function Analytics() {
  const s = useSession(),
    day = today(s.profile!.timeZone)
  const [period, set] = useState('6'),
    [from, start] = useState(day),
    [to, end] = useState(day)
  const date = new Date(day + 'T00:00:00Z')
  if (period === '30') date.setUTCDate(date.getUTCDate() - 29)
  else if (Number(period)) date.setUTCMonth(date.getUTCMonth() - Number(period) + 1, 1)
  const range =
    period === 'custom'
      ? { start: from, end: to }
      : { start: period === 'all' ? '' : date.toISOString().slice(0, 10), end: day }
  const valid = !!range.end && range.start <= range.end && (period !== 'custom' || !!range.start)
  const q = useQuery({
    queryKey: ['private', s.account, 'analytics', range],
    enabled: valid,
    queryFn: ({ signal }) => request<Metrics>('analytics', 'POST', range, {}, signal),
  })
  const m = q.data
  const a = new Date((range.start || Object.keys(m?.months ?? {}).sort()[0] + '-01') + 'T00:00Z'),
    b = new Date(range.end + 'T00:00Z')
  const count =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + 1
  return (
    <>
      <div className="heading">
        <h1>Analytics</h1>
        <select value={period} aria-label="Date range" onChange={(e) => set(e.target.value)}>
          <option value="30">Last 30 days</option>
          {[3, 6, 12].map((n) => (
            <option key={n} value={n}>
              Last {n} months
            </option>
          ))}
          <option value="all">All time</option>
          <option value="custom">Custom range</option>
        </select>
      </div>
      {period === 'custom' && (
        <div className="fields mb-5">
          <label>
            From
            <input type="date" value={from} onChange={(e) => start(e.target.value)} />
          </label>
          <label>
            To
            <input type="date" max={day} value={to} onChange={(e) => end(e.target.value)} />
          </label>
        </div>
      )}
      {!valid ? (
        <p role="alert">Check your dates.</p>
      ) : q.error ? (
        <Problem error={q.error} retry={q.refetch} />
      ) : !m ? (
        <Loading />
      ) : !m.total ? (
        <div className="empty panel">No applications in this period.</div>
      ) : (
        <div className="dash">
          <div className="duo equal">
            {(
              [
                ['Interview', m.interviewed, 'an interview scheduled or completed'],
                ['Offer', m.offers, 'an offer received, accepted or declined'],
              ] as const
            ).map(([label, n, detail]) => (
              <section key={label} className="panel stack">
                <h2>{label} conversion</h2>
                <strong>{Number(((100 * n) / m.total).toFixed(1))}%</strong>
                <p>
                  {n} of {m.total} applications submitted in this period have recorded {detail}.
                </p>
              </section>
            ))}
          </div>
          {count > 24 && <p>Showing the most recent 24 months in the chart.</p>}
          <Trend data={m} end={range.end} count={Math.min(24, count)} />
          <div className="duo equal">
            <Bars title="Status distribution" rows={m.distribution} total={m.total} status />
            <Bars
              title="Employment"
              rows={[
                { name: 'Jobs', count: m.jobs },
                { name: 'Internships', count: m.internships },
              ]}
              total={m.total}
            />
          </div>
          <Bars title="Applications by platform" rows={m.platforms} total={m.total} />
        </div>
      )}
    </>
  )
}
