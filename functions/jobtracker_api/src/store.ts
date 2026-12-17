import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import {
  entry,
  profile,
  type Profile,
  type Application,
  type Entry,
  type EventItem,
} from '../../../shared/model'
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
  throw new Failure(409, 'This record has changed. Refresh before trying again.')
}
export type Table = 'Users_Profile' | 'Application_Revisions'
type Fields = Record<string, string>
export type Db = {
  hasDeletion: (id: string) => Promise<boolean>
  read: (table: Table, id?: string) => Promise<Fields[]>
  insert: (table: Table, values: Fields) => Promise<void>
  updateProfile: (row: string, values: Fields) => Promise<void>
  remove: (table: Table, ids: string[]) => Promise<void>
}
export type Identity = {
  user: string
  email: string
  db: Db
  reset: () => Promise<void>
  deleteVerified?: () => Promise<void>
}
const validId = z.uuidv4()
const delta = entry.partial()
export class Workspace {
  constructor(private db: Db) {}
  async getProfile() {
    const [p] = await this.db.read('Users_Profile')
    if (!p) return null
    if (p.Deletion === 'pending') throw new Failure(403, 'Account deletion in progress.')
    return profile.parse({
      username: p.Username,
      displayName: p.Display_Name,
      timeZone: p.Time_Zone,
    })
  }
  async saveProfile(p: Profile, create: boolean) {
    const [row] = await this.db.read('Users_Profile')
    if (Boolean(row) === create) conflict()
    const values = { Username: p.username, Display_Name: p.displayName, Time_Zone: p.timeZone }
    if (row) await this.db.updateProfile(row.ROWID, values)
    else await this.db.insert('Users_Profile', values)
  }
  // A single immutable revision commits both the patch and the status event.
  // Catalyst's unique Revision_Key arbitrates simultaneous writes at the same version.
  async read(id?: string) {
    const rows = await this.db.read('Application_Revisions', id)
    const result = new Map<string, Application>()
    const deleted = new Set(rows.filter((r) => r.Kind === 'delete').map((r) => r.Application_ID))
    for (const r of rows.sort((a, b) => Number(a.Revision) - Number(b.Revision))) {
      if (deleted.has(r.Application_ID)) continue
      const key = validId.parse(r.Application_ID)
      const prev = result.get(key)
      const version = Number(r.Revision)
      if (version !== (prev?.version ?? 0) + 1) throw new Error('Non-contiguous revisions')
      const patch = delta.parse(JSON.parse(r.Changes))
      const previous = prev
        ? Object.fromEntries(Object.keys(entry.shape).map((k) => [k, prev[k as keyof Entry]]))
        : {}
      const values = entry.parse({ ...previous, ...patch })
      const history: EventItem[] = prev?.history ?? []
      if (prev?.status !== values.status)
        history.push({
          from: prev?.status ?? null,
          to: values.status,
          at: r.Changed_At,
          note: r.Change_Note?.trim() || '',
        })
      result.set(key, {
        ...values,
        id: key,
        version,
        created: prev?.created ?? r.Changed_At,
        updated: r.Changed_At,
        history,
      })
    }
    return Array.from(result.values())
  }
  async one(id: string) {
    return (await this.read(id))[0] ?? missing()
  }
  async commit(id: string, version: number, patch: Partial<Entry>, note = '', kind = 'save') {
    const data = JSON.stringify(patch)
    if (data.length > 9500) throw new Failure(422, 'Shorten the application notes or link.')
    await this.db.insert('Application_Revisions', {
      Application_ID: id,
      Revision: String(version),
      Revision_Key: id + '_' + version,
      Changed_At: new Date().toISOString(),
      Changes: data,
      Change_Note: note || ' ',
      Kind: kind,
    })
    // A delayed writer can reuse a revision key after deletion frees it. If the
    // marker won that race, resume cleanup instead of acknowledging the write.
    if (kind === 'save' && (await this.db.hasDeletion(id))) {
      await this.delete(id, version)
      conflict()
    }
  }
  async create(data: Entry, id: string = randomUUID()) {
    if (await this.db.hasDeletion(id)) conflict()
    await this.commit(id, 1, data)
    return id
  }
  async update(id: string, expected: number, fields: Partial<Entry>, note: string) {
    const current = await this.one(id)
    if (current.version !== expected) conflict()
    const patch = Object.fromEntries(
      Object.entries(fields).filter(([key, value]) => current[key as keyof Entry] !== value),
    )
    if (note && !patch.status)
      throw new Failure(422, 'Select a different status to add a timeline note.')
    if (Object.keys(patch).length) await this.commit(id, expected + 1, patch, note)
  }
  async delete(id: string, expected: number) {
    const rows = await this.db.read('Application_Revisions', id)
    if (!rows.length) missing()
    const last = Math.max(...rows.map((r) => Number(r.Revision)))
    const tombstone = rows.find((r) => r.Kind === 'delete')
    if (!tombstone) {
      if (last !== expected) conflict()
      await this.commit(id, last + 1, {}, '', 'delete')
    }
    // Keep the empty deletion marker to reject stale operations and retried creation.
    await this.db.remove(
      'Application_Revisions',
      rows.filter((r) => r.Kind !== 'delete').map((r) => r.ROWID),
    )
  }
  async erase(deleteVerified: () => Promise<void>) {
    const [row] = await this.db.read('Users_Profile')
    if (!row) missing()
    await this.db.updateProfile(row.ROWID, { Deletion: 'pending' })
    const revisions = await this.db.read('Application_Revisions')
    await this.db.remove(
      'Application_Revisions',
      revisions.map((r) => r.ROWID),
    )
    if ((await this.db.read('Application_Revisions')).length) throw new Error('Incomplete deletion')
    await deleteVerified()
    await this.db.remove('Users_Profile', [row.ROWID])
  }
}
