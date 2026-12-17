import { Datastore } from '@zcatalyst/datastore'
import { zcAuth, UserManagement } from '@zcatalyst/auth/node'
import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import { api } from './http'
import { type Db, type Identity, Failure } from './store'
const origin = process.env.JOBTRACKER_ORIGIN ?? ''
const digits = z.string().regex(/^\d{1,25}$/)
async function write(operation: Promise<unknown>) {
  try {
    await operation
  } catch (error) {
    if (error instanceof Error && /unique|duplicate/i.test(error.message))
      throw new Failure(409, 'Already in use or changed. Refresh and try again.')
    throw error
  }
}
function scopedDb(client: Datastore, owner: string): Db {
  const user = digits.parse(owner)
  const allowed = new Set<string>()
  return {
    async hasDeletion(id) {
      const key = z.uuidv4().parse(id)
      const rows = await client.executeZCQLQuery(
        `SELECT ROWID FROM Application_Revisions WHERE Owner_ID = '${user}' AND Application_ID = '${key}' AND Kind = 'delete' LIMIT 1`,
      )
      return rows.length > 0
    },
    async read(table, id) {
      const filter = id ? " AND Application_ID = '" + z.uuidv4().parse(id) + "'" : ''
      const result: Record<string, string>[] = []
      let after = '0'
      for (;;) {
        const statement =
          'SELECT * FROM ' +
          table +
          " WHERE Owner_ID = '" +
          user +
          "'" +
          filter +
          ' AND ROWID > ' +
          after +
          ' ORDER BY ROWID ASC LIMIT 300'
        const rows = await client.executeZCQLQuery(statement)
        for (const data of rows) {
          const row = data[table] as Record<string, string>
          if (row.Owner_ID !== user || (id && row.Application_ID !== id))
            throw new Error('Owner check failed')
          const rowID = digits.parse(row.ROWID)
          if (BigInt(rowID) <= BigInt(after)) throw new Error('Invalid pagination')
          after = rowID
          allowed.add(table + ':' + rowID)
          result.push(row)
        }
        if (rows.length < 300) return result
      }
    },
    insert: (table, fields) => write(client.table(table).insertRow({ ...fields, Owner_ID: user })),
    async updateProfile(row, fields) {
      if (!allowed.has('Users_Profile:' + row)) throw new Error('Unverified profile')
      await write(client.table('Users_Profile').updateRow({ ...fields, ROWID: row }))
    },
    async remove(table, ids) {
      if (!ids.every((id) => allowed.has(table + ':' + id))) throw new Error('Unverified rows')
      for (let i = 0; i < ids.length; i += 100)
        await client.table(table).deleteRows(ids.slice(i, i + 100))
    },
  }
}
async function authenticate(req: IncomingMessage): Promise<Identity> {
  const denied = new Failure(401, 'Sign in required.')
  // SDK's public type lists custom credentials but its Advanced I/O entry point takes IncomingMessage.
  const request = req as unknown as Parameters<typeof zcAuth.init>[0]
  const session = await zcAuth.init(request, { type: 'advancedio', scope: 'user' }).catch(() => {
    throw denied
  })
  const users = new UserManagement(session)
  const current = await users.getCurrentUser().catch(() => {
    throw denied
  })
  if (
    !current ||
    current.status !== 'ACTIVE' ||
    current.is_confirmed !== true ||
    current.role_details?.role_name !== 'App User' ||
    !digits.safeParse(current.user_id).success
  )
    throw denied
  const admin = await zcAuth.init(request, { type: 'advancedio', scope: 'admin' })
  return {
    user: current.user_id,
    email: current.email_id,
    db: scopedDb(new Datastore(admin), current.user_id),
    async reset() {
      await users.resetPassword(current.email_id, {
        platform_type: 'web',
        redirect_url: origin + '/app/',
      })
    },
  }
}
if (origin && !origin.startsWith('https://')) throw new Error('HTTPS required')
module.exports = api(authenticate, origin)
