import type { Authenticate } from '../backend/src/http.ts'
import { conflict, Failure, type Db, type ProfileState } from '../backend/src/store.ts'
import type { ApplicationSnapshot, EventItem } from '../shared/model.ts'

export function memory(): Authenticate {
  const users = new Map<
    string,
    {
      profile: ProfileState
      records: Map<string, ApplicationSnapshot | 'deleted'>
      events: Map<string, EventItem[]>
      pending: Set<string>
    }
  >()
  const usernames = new Map<string, string>()
  const disabled = new Set<string>()
  return async (req) => {
    const fixture = req.headers.cookie?.match(/(?:^|; )fixture=(101|202)(?:;|$)/)?.[1]
    if (!fixture || disabled.has(fixture)) throw new Failure(401, 'Sign in required.')
    const state = users.get(fixture) ?? {
      profile: null,
      records: new Map(),
      events: new Map(),
      pending: new Set<string>(),
    }
    users.set(fixture, state)
    function active() {
      if (!state.profile || state.profile.deleting) conflict()
    }
    const db: Db = {
      async profile() {
        return structuredClone(state.profile)
      },
      async saveProfile(profile, previous) {
        if (
          state.profile?.deleting ||
          (state.profile?.version ?? 0) !== (previous && !previous.deleting ? previous.version : 0)
        )
          conflict()
        const owner = usernames.get(profile.username)
        if (owner && owner !== fixture) conflict()
        if (state.profile) usernames.delete(state.profile.profile.username)
        usernames.set(profile.username, fixture)
        state.profile = { profile, version: (state.profile?.version ?? 0) + 1, deleting: false }
      },
      async list() {
        return Array.from(state.records.values())
          .filter((r) => r !== 'deleted')
          .map((r) => structuredClone(r))
      },
      async exportPage(after) {
        const records = Array.from(state.records.values())
          .filter((r) => r !== 'deleted' && (!after || r.id > after))
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((r) => structuredClone(r))
        const page = records.slice(0, 60)
        return { records: page, cursor: records.length > 60 ? page.at(-1)?.id : undefined }
      },
      async get(id) {
        return structuredClone(state.records.get(id))
      },
      async history(id) {
        return structuredClone(state.events.get(id) ?? [])
      },
      async save(record, expected, event) {
        active()
        const existing = state.records.get(record.id)
        if (existing === 'deleted' || (existing?.version ?? 0) !== expected) conflict()
        state.records.set(record.id, structuredClone(record))
        if (event) state.events.set(record.id, [...(state.events.get(record.id) ?? []), event])
      },
      async markDeleted(id, expected) {
        active()
        const existing = state.records.get(id)
        if (!existing || existing === 'deleted' || existing.version !== expected) conflict()
        state.records.set(id, 'deleted')
        state.pending.add(id)
      },
      async clearHistory(id) {
        state.events.delete(id)
        state.pending.delete(id)
        return true
      },
      async pendingDeletion() {
        return state.pending.values().next().value
      },
      async erase() {
        if (state.profile && !state.profile.deleting)
          usernames.delete(state.profile.profile.username)
        state.profile = { deleting: true }
        state.records.clear()
        state.events.clear()
        state.pending.clear()
      },
    }
    return {
      user: '00000000-0000-4000-8000-000000000' + fixture,
      email: fixture + '@example.test',
      db,
      async logout() {},
      async reset() {},
      async deleteVerified() {
        disabled.add(fixture)
      },
    }
  }
}
