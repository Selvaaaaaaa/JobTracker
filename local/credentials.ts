import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb'
import { type DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'
import { dynamo } from '../backend/src/dynamo.ts'
import { Workspace } from '../backend/src/store.ts'
import { blank } from '../shared/model.ts'
import { localControl, localTable } from './db.ts'

const derive = promisify(scrypt)
export const privateDirectory = resolve('.local-data')
const starterFile = resolve(privateDirectory, 'starter-accounts.json')
const users = [
  {
    email: 'alex@example.test',
    username: 'alex_demo',
    displayName: 'Alex Morgan',
    company: 'Northline Labs',
    title: 'Platform Engineer',
    type: 'Full-time',
  },
  {
    email: 'sam@example.test',
    username: 'sam_demo',
    displayName: 'Sam Parker',
    company: 'Fernbridge Studio',
    title: 'Design Intern',
    type: 'Internship',
  },
] as const
const seeds = z
  .array(z.strictObject({ email: z.email(), password: z.string().min(20) }))
  .length(users.length)

export const authKey = (email: string) => ({ pk: 'LOCAL_AUTH#' + email, sk: 'PASSWORD' })
export type LocalAccount = {
  id: string
  salt: string
  digest: string
  generation: number
  seeded?: boolean
}

export async function passwordDigest(password: string, salt: string) {
  return (await derive(password, salt, 64)) as Buffer
}

export async function passwordMatches(password: string, account?: LocalAccount) {
  // Keep the password derivation path the same for unknown and provisioned addresses.
  const check = await passwordDigest(password, account?.salt ?? 'unknown-local-account')
  const digest = account ? Buffer.from(account.digest, 'hex') : Buffer.alloc(64)
  return timingSafeEqual(check, digest) && Boolean(account)
}

export async function localAccount(client: DynamoDBDocumentClient, table: string, email: string) {
  const result = await client.send(
    new GetCommand({ TableName: table, Key: authKey(email), ConsistentRead: true }),
  )
  return result.Item?.id ? (result.Item as LocalAccount) : undefined
}

async function seedPasswords() {
  await mkdir(privateDirectory, { recursive: true })
  try {
    await writeFile(
      starterFile,
      JSON.stringify(
        users.map(({ email }) => ({ email, password: randomBytes(24).toString('base64url') })),
        null,
        2,
      ) + '\n',
      { mode: 0o600, flag: 'wx' },
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  return seeds.parse(JSON.parse(await readFile(starterFile, 'utf8')))
}

export async function seedLocal(client: DynamoDBDocumentClient) {
  const passwords = await seedPasswords()
  for (const demo of users) {
    const key = authKey(demo.email)
    const password = passwords.find(({ email }) => email === demo.email)?.password
    if (!password) throw Error('The local starter file is missing a test account.')
    let account = await localAccount(client, localTable, demo.email)
    if (!account) {
      const salt = randomBytes(16).toString('hex')
      account = {
        id: randomUUID(),
        salt,
        digest: (await passwordDigest(password, salt)).toString('hex'),
        generation: 1,
      }
      try {
        await client.send(
          new PutCommand({
            TableName: localTable,
            Item: { ...key, ...account },
            ConditionExpression: 'attribute_not_exists(pk)',
          }),
        )
      } catch (error) {
        if (error instanceof ConditionalCheckFailedException) continue
        throw error
      }
    }
    if (account.seeded) continue
    const db = dynamo(client, localTable, localControl, account.id)
    const workspace = new Workspace(db)
    if (!(await db.profile()))
      await workspace.saveProfile(
        { username: demo.username, displayName: demo.displayName, timeZone: 'Asia/Kolkata' },
        true,
      )
    const id =
      demo.type === 'Internship'
        ? '30f4851d-b139-4000-8000-000000000002'
        : '30f4851d-b139-4000-8000-000000000001'
    if (!(await db.get(id)))
      await workspace.create(
        { ...blank('2025-12-01'), company: demo.company, title: demo.title, type: demo.type },
        id,
      )
    await client.send(
      new PutCommand({
        TableName: localTable,
        Item: { ...key, ...account, seeded: true },
        ConditionExpression: 'id = :id AND generation = :existing',
        ExpressionAttributeValues: { ':id': account.id, ':existing': account.generation },
      }),
    )
  }
}
