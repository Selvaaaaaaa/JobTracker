import { BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts'
import type { Metrics } from '../../shared/metrics'
import { type Status, colors } from '../../shared/model'
export function Trend({ data, end, count = 6 }: { data: Metrics; end: string; count?: number }) {
  const last = new Date(end.slice(0, 7) + '-01T00:00:00Z')
  const rows = Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() - count + 1 + i, 1))
    return {
      month: new Intl.DateTimeFormat('en', {
        timeZone: 'UTC',
        month: 'short',
        ...(count > 12 ? { year: '2-digit' } : {}),
      }).format(d),
      value: data.months[d.toISOString().slice(0, 7)] ?? 0,
    }
  })
  return (
    <section className="panel trend">
      <h2>Applications by month</h2>
      <div
        className="chart"
        role="img"
        aria-label={rows.map((r) => r.month + ' ' + r.value).join(', ')}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ left: -20, top: 8, right: 4, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="4 4" />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={9}
              stroke="var(--muted)"
              fontSize={12}
            />
            <YAxis
              allowDecimals={false}
              axisLine={false}
              tickLine={false}
              tickMargin={10}
              stroke="var(--muted)"
              fontSize={12}
            />
            <Tooltip
              cursor={{ fill: 'var(--hover)' }}
              contentStyle={{
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 8,
              }}
            />
            <Bar
              name="Applications"
              dataKey="value"
              fill="var(--chart)"
              maxBarSize={44}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
export function Bars({
  title,
  rows,
  total,
  status = false,
}: {
  title: string
  rows: Metrics['distribution'] | Metrics['platforms']
  total: number
  status?: boolean
}) {
  return (
    <section className="panel stack">
      <h2>{title}</h2>
      {rows.map((r) => (
        <div key={r.name} className={'bar-row ' + (status ? colors[r.name as Status] : 'purple')}>
          <div className="line">
            <span>{r.name}</span>
            <b>{r.count}</b>
          </div>
          <div>
            <span style={{ width: (100 * r.count) / (total || 1) + '%' }} />
          </div>
        </div>
      ))}
    </section>
  )
}
