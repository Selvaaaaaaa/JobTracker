import type {
  ApplicationListItem,
  ApplicationSnapshot,
  Entry,
  EventItem,
  Profile,
  Status,
} from '../../shared/model.ts'

export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export function missing(): never {
  throw new Failure(404, 'Record not found.')
}

export function conflict(): never {
  throw new Failure(409, 'This record has changed or is already in use. Refresh and try again.')
}

export type ProfileState =
  { version: number; profile: Profile; deleting: false } | { deleting: true } | null

export type Db = {
  profile: () => Promise<ProfileState>
  saveProfile: (profile: Profile, previous: ProfileState) => Promise<void>
  list: () => Promise<ApplicationListItem[]>
  exportPage: (after?: string) => Promise<{ records: ApplicationSnapshot[]; cursor?: string }>
  get: (id: string) => Promise<ApplicationSnapshot | 'deleted' | undefined>
  history: (id: string, version: number) => Promise<EventItem[]>
  save: (record: ApplicationSnapshot, expected: number, event?: EventItem) => Promise<void>
  markDeleted: (id: string, expected: number) => Promise<void>
  clearHistory: (id: string) => Promise<boolean>
  pendingDeletion: () => Promise<string | undefined>
  erase: () => Promise<void>
}

export type Identity = {
  user: string
  email: string
  db: Db
  logout: () => Promise<void>
  reset: (confirmation?: { code: string; password: string }) => Promise<void>
  deleteVerified?: () => Promise<void>
}

function milestones(status: Status, previous?: ApplicationSnapshot['milestones']) {
  return {
    interviewed:
      previous?.interviewed === true ||
      ['Interview Scheduled', 'Interview Completed'].includes(status),
    offered:
      previous?.offered === true ||
      ['Offer Accepted', 'Offer Received', 'Offer Declined'].includes(status),
  }
}

export class Workspace {
  constructor(private db: Db) {}

  async saveProfile(profile: Profile, create: boolean) {
    const previous = await this.db.profile()
    if (previous?.deleting || Boolean(previous) === create) conflict()
    await this.db.saveProfile(profile, previous)
  }

  read() {
    return this.db.list()
  }

  private async snapshot(id: string) {
    const current = await this.db.get(id)
    if (!current || current === 'deleted') missing()
    return current
  }

  async one(id: string) {
    const current = await this.snapshot(id)
    return { ...current, history: await this.db.history(id, current.version) }
  }

  async create(data: Entry, id: string) {
    const at = new Date().toISOString()
    await this.db.save(
      { ...data, id, version: 1, created: at, updated: at, milestones: milestones(data.status) },
      0,
      { from: null, to: data.status, at, note: '' },
    )
    return id
  }

  async update(id: string, expected: number, fields: Partial<Entry>, note: string) {
    const current = await this.snapshot(id)
    if (current.version !== expected) conflict()
    const changed = Object.entries(fields).some(
      ([key, value]) => current[key as keyof Entry] !== value,
    )
    const status = fields.status ?? current.status
    if (note && status === current.status)
      throw new Failure(422, 'Select a different status to add a timeline note.')
    if (!changed) return
    const at = new Date().toISOString()
    const event =
      status === current.status ? undefined : { from: current.status, to: status, at, note }
    await this.db.save(
      {
        ...current,
        ...fields,
        updated: at,
        version: expected + 1,
        milestones: milestones(status, current.milestones),
      },
      expected,
      event,
    )
  }

  async delete(id: string, expected: number) {
    const current = await this.db.get(id)
    if (!current) missing()
    if (current !== 'deleted') {
      if (current.version !== expected) conflict()
      try {
        await this.db.markDeleted(id, expected)
      } catch (error) {
        if (
          !(error instanceof Failure) ||
          error.status !== 409 ||
          (await this.db.get(id)) !== 'deleted'
        )
          throw error
      }
    }
    return this.db.clearHistory(id)
  }

  async resumeDeletion() {
    const pending = await this.db.pendingDeletion()
    if (pending) await this.db.clearHistory(pending)
    return Boolean(await this.db.pendingDeletion())
  }

  async erase(deleteVerified: () => Promise<void>) {
    await this.db.erase()
    await deleteVerified()
  }
}
