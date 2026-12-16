import { type Application as App, type Search, active, summary, upcoming, statuses } from './model'
const offered = (a: App) =>
  a.history.some((e) => ['Offer Accepted', 'Offer Received', 'Offer Declined'].includes(e.to))
const interviewed = (a: App) =>
  a.history.some((e) => ['Interview Scheduled', 'Interview Completed'].includes(e.to))
const pending = (a: App) => ['Applied', 'Under Review', 'On Hold'].includes(a.status)
export function list(all: App[], q: Search, day: string) {
  const filtered = all.filter((a) => {
    const group = {
      All: true,
      Pending: pending(a),
      Interviews: upcoming(a, day),
      Offers: offered(a),
      Rejected: a.status === 'Rejected',
      'This month': a.applied.startsWith(day.slice(0, 7)),
      Shortlisted: a.status === 'Shortlisted',
      Internships: a.type === 'Internship',
      Jobs: a.type !== 'Internship',
    }
    return (
      group[q.group] &&
      [a.company, a.title].some((v) => v.toLowerCase().includes(q.term.toLowerCase())) &&
      (['type', 'status', 'mode', 'priority'] as const).every((k) => !q[k] || a[k] === q[k]) &&
      (!q.platform || a.platform.toLowerCase() === q.platform.toLowerCase()) &&
      a.applied >= q.start &&
      (!q.end || a.applied <= q.end)
    )
  })
  function key(a: App) {
    switch (q.sort) {
      case 'Company name':
        return a.company.toLowerCase()
      case 'Recently updated':
        return a.updated
      case 'Upcoming interview':
        return upcoming(a, day) ? a.interview : '~'
      case 'Upcoming follow-up':
        return active(a) && a.followUp >= day ? a.followUp : '~'
      default:
        return a.applied
    }
  }
  const desc = ['Newest first', 'Recently updated'].includes(q.sort)
  filtered.sort(
    (a, b) =>
      (desc ? -1 : 1) * (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) ||
      b.created.localeCompare(a.created) ||
      a.id.localeCompare(b.id),
  )
  return {
    total: filtered.length,
    items: filtered.slice((q.page - 1) * 20, q.page * 20).map(summary),
  }
}
export function metrics(all: App[], day: string) {
  const platforms = new Map<string, number>(),
    months = new Map<string, number>()
  for (const a of all) {
    const name = a.platform || 'Not specified',
      month = a.applied.slice(0, 7)
    platforms.set(name, (platforms.get(name) ?? 0) + 1)
    months.set(month, (months.get(month) ?? 0) + 1)
  }
  const total = all.length,
    internships = all.filter((a) => a.type === 'Internship').length
  return {
    total,
    internships,
    jobs: total - internships,
    pending: all.filter(pending).length,
    interviews: all.filter((a) => upcoming(a, day)).length,
    interviewed: all.filter(interviewed).length,
    offers: all.filter(offered).length,
    thisMonth: months.get(day.slice(0, 7)) ?? 0,
    distribution: statuses
      .map((name) => ({ name, count: all.filter((a) => a.status === name).length }))
      .filter((d) => d.count),
    platforms: Array.from(platforms, ([name, count]) => ({ name, count })).sort(
      (a, b) => b.count - a.count,
    ),
    months: Object.fromEntries(months),
  }
}
export function dashboard(all: App[], day: string) {
  const agenda = all
    .flatMap((a) => {
      const item = summary(a)
      return [
        ...(active(a) && a.followUp ? [{ ...item, kind: 'Follow up', date: a.followUp }] : []),
        ...(upcoming(a, day) ? [{ ...item, kind: 'Interview', date: a.interview }] : []),
      ]
    })
    .sort((a, b) => a.date.localeCompare(b.date))
  return {
    ...metrics(all, day),
    day,
    agenda,
    recent: all
      .sort((a, b) => b.applied.localeCompare(a.applied) || b.created.localeCompare(a.created))
      .slice(0, 5)
      .map(summary),
  }
}
export type Dashboard = ReturnType<typeof dashboard>
export type Metrics = ReturnType<typeof metrics>
