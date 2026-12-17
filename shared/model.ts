import { z } from 'zod'

export const statuses = [
  'Applied',
  'Under Review',
  'Shortlisted',
  'Assessment Scheduled',
  'Assessment Completed',
  'Interview Scheduled',
  'Interview Completed',
  'Selected',
  'Offer Received',
  'Offer Accepted',
  'Offer Declined',
  'Rejected',
  'No Response',
  'On Hold',
  'Withdrawn',
  'Joined',
] as const
export const types = [
  'Internship',
  'Full-time',
  'Part-time',
  'Contract',
  'Freelance',
  'Apprenticeship',
] as const
export const modes = ['Remote', 'Hybrid', 'On-site', 'Not specified'] as const
export const priorities = ['Low', 'Medium', 'High'] as const
export const sorts = [
  'Newest first',
  'Oldest first',
  'Recently updated',
  'Upcoming follow-up',
  'Upcoming interview',
  'Company name',
] as const
export const groups = [
  'All',
  'Pending',
  'Interviews',
  'Offers',
  'Rejected',
  'This month',
  'Shortlisted',
  'Internships',
  'Jobs',
] as const
const text = z.string().trim().max(150)
const date = z.iso.date()
const optionalDate = date.or(z.literal(''))
export const profile = z.strictObject({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,30}$/, 'Use 3–30 letters, numbers or underscores.'),
  displayName: text.min(1, 'Enter your display name.'),
  timeZone: z
    .string()
    .max(70)
    .refine((t) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: t })
        return true
      } catch {
        return false
      }
    }, 'Choose a valid timezone.'),
})
export type Profile = z.infer<typeof profile>
export type Session = {
  email: string
  profile: Profile | null
  account: string
  deleting?: boolean
  cleanupPending?: boolean
}
export const entry = z.strictObject({
  company: text.min(1, 'Enter the company name.'),
  title: text.min(1, 'Enter a job title.'),
  type: z.enum(types),
  applied: date,
  status: z.enum(statuses),
  mode: z.enum(modes),
  location: text,
  platform: text,
  url: z
    .url({ protocol: /^https$/ })
    .max(1000)
    .refine(
      (v) => URL.canParse(v) && !new URL(v).username && !new URL(v).password,
      'Do not include credentials.',
    )
    .or(z.literal('')),
  compensation: text,
  recruiter: text,
  email: z.email().max(254).or(z.literal('')),
  interview: optionalDate,
  followUp: optionalDate,
  priority: z.enum([...priorities, '']),
  notes: z.string().trim().max(3000),
})
export const change = z.strictObject({
  status: z.enum(statuses),
  note: z.string().trim().max(500).default(''),
})
export type Entry = z.infer<typeof entry>
export type Status = Entry['status']
export type EventItem = { from: Status | null; to: Status; at: string; note: string }
export type ApplicationSnapshot = Omit<Application, 'history'> & {
  milestones: { interviewed: boolean; offered: boolean }
}
export const listFields = [
  'id',
  'title',
  'company',
  'type',
  'applied',
  'status',
  'interview',
  'followUp',
  'created',
  'updated',
  'mode',
  'priority',
  'platform',
  'milestones',
] as const satisfies readonly (keyof ApplicationSnapshot)[]
export type ApplicationListItem = Pick<ApplicationSnapshot, (typeof listFields)[number]>
export type Application = Entry & {
  id: string
  version: number
  created: string
  updated: string
  history: EventItem[]
}
export const search = z.strictObject({
  term: text,
  group: z.enum(groups),
  status: z.enum([...statuses, '']),
  type: z.enum([...types, '']),
  mode: z.enum([...modes, '']),
  priority: z.enum([...priorities, '']),
  platform: text,
  start: optionalDate,
  end: optionalDate,
  sort: z.enum(sorts),
  page: z.number().int().min(1).max(100000),
})
export type Search = z.infer<typeof search>
export const initial: Search = {
  term: '',
  group: 'All',
  status: '',
  type: '',
  mode: '',
  priority: '',
  platform: '',
  start: '',
  end: '',
  sort: 'Newest first',
  page: 1,
}
export function today(zone: string, time = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(time)
}
export function human(date: string, short = false) {
  return date
    ? new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: short ? undefined : 'numeric',
        timeZone: 'UTC',
      }).format(new Date(date + 'T00:00:00Z'))
    : '—'
}
export const colors: Record<Status, string> = {
  Applied: 'neutral',
  'Under Review': 'purple',
  Shortlisted: 'green',
  'Assessment Scheduled': 'blue',
  'Assessment Completed': 'cyan',
  'Interview Scheduled': 'blue',
  'Interview Completed': 'cyan',
  Selected: 'green',
  'Offer Received': 'green',
  'Offer Accepted': 'green',
  'Offer Declined': 'amber',
  Rejected: 'red',
  'No Response': 'neutral',
  'On Hold': 'amber',
  Withdrawn: 'neutral',
  Joined: 'green',
}
export const blank = (day: string): Entry => ({
  company: '',
  title: '',
  type: 'Full-time',
  applied: day,
  status: 'Applied',
  mode: 'Not specified',
  location: '',
  platform: '',
  url: '',
  compensation: '',
  recruiter: '',
  email: '',
  interview: '',
  followUp: '',
  priority: '',
  notes: '',
})
export function summary(a: ApplicationListItem) {
  const { id, title, company, type, applied, status, interview, followUp } = a
  return { id, title, company, type, applied, status, interview, followUp }
}
export type Row = ReturnType<typeof summary>
export type Page = { items: Row[]; total: number }
export const upcoming = (a: Row, day: string) =>
  a.status === 'Interview Scheduled' && a.interview >= day
export const active = (a: Row) =>
  !['Rejected', 'Offer Declined', 'Withdrawn', 'Joined', 'Offer Accepted'].includes(a.status)
