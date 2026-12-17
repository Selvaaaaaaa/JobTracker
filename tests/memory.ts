import { Failure, type Identity, type Table } from '../functions/jobtracker_api/src/store'
import type { IncomingMessage } from 'node:http'
type Stored = Record<string, string> & { ROWID: string; Owner_ID: string }
export function memory() {
  const data: Record<Table, Stored[]> = { Users_Profile: [], Application_Revisions: [] }
  const disabled = new Set<string>()
  let seq = 0
  return async (req: IncomingMessage): Promise<Identity> => {
    const user = req.headers.cookie?.match(/(?:^|; )fixture=(101|202)(?:;|$)/)?.[1]
    if (!user || disabled.has(user)) throw new Failure(401, 'Sign in required.')
    function unique(name: string) {
      if (data.Users_Profile.some((r) => r.Owner_ID !== user && r.Username === name))
        throw new Failure(409, 'Username unavailable.')
    }
    return {
      user,
      email: user + '@example.test',
      async reset() {},
      async deleteVerified() {
        disabled.add(user)
      },
      db: {
        async hasDeletion(id) {
          return data.Application_Revisions.some(
            (r) => r.Owner_ID === user && r.Application_ID === id && r.Kind === 'delete',
          )
        },
        async read(table, id) {
          return data[table]
            .filter((r) => r.Owner_ID === user && (!id || id === r.Application_ID))
            .map((r) => ({ ...r }))
        },
        async insert(table, fields) {
          if (table === 'Users_Profile') unique(fields.Username)
          if (
            data[table].some((r) =>
              table === 'Users_Profile'
                ? r.Owner_ID === user
                : r.Revision_Key === fields.Revision_Key,
            )
          )
            throw new Failure(409, 'Duplicate revision.')
          data[table].push({ ...fields, ROWID: String(++seq), Owner_ID: user })
        },
        async updateProfile(id, fields) {
          unique(fields.Username)
          const row = data.Users_Profile.find((r) => r.Owner_ID === user && r.ROWID === id)
          if (!row) throw new Error()
          Object.assign(row, fields)
        },
        async remove(table, ids) {
          data[table] = data[table].filter((r) => r.Owner_ID !== user || !ids.includes(r.ROWID))
        },
      },
    }
  }
}
