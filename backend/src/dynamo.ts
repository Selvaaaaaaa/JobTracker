import { TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import {
  type DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  type QueryCommandInput,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import type { ApplicationSnapshot, EventItem, Profile } from '../../shared/model.ts'
import { conflict, Failure, type Db, type ProfileState } from './store.ts'

type Write = NonNullable<TransactWriteCommandInput['TransactItems']>[number]
type Key = { pk: string; sk: string }
type Item = Key & {
  profile?: Profile
  version?: number
  deleting?: boolean
  deleted?: boolean
  record?: ApplicationSnapshot
  event?: EventItem
}

export function sessionRevocations(client: DynamoDBDocumentClient, TableName: string) {
  const key = (id: string): Key => ({ pk: 'SESSION#' + id, sk: 'REVOKED' })
  return {
    async revoked(id: string) {
      const result = await client.send(
        new GetCommand({ TableName, Key: key(id), ConsistentRead: true }),
      )
      return Boolean(result.Item)
    },
    async revoke(id: string) {
      // Outlives the app client's one-hour refresh lifetime plus access-token validity.
      const Item = { ...key(id), expiresAt: Math.floor(Date.now() / 1000) + 7200 }
      await client.send(new PutCommand({ TableName, Item }))
    },
  }
}

const appKey = (id: string) => 'APP#' + id
const eventPrefix = (id: string) => 'EVENT#' + id + '#'
const eventKey = (id: string, version: number) =>
  eventPrefix(id) + String(version).padStart(16, '0')

export function dynamo(client: DynamoDBDocumentClient, TableName: string, sub: string): Db {
  const pk = 'USER#' + sub
  const key = (sk: string): Key => ({ pk, sk })
  const profileKey = key('PROFILE')
  const usernameKey = (username: string): Key => ({ pk: 'NAME#' + username, sk: 'CLAIM' })
  const available = 'attribute_not_exists(pk)'
  const active = {
    ConditionCheck: {
      TableName,
      Key: profileKey,
      ConditionExpression: 'attribute_exists(#profile) AND attribute_not_exists(deleting)',
      ExpressionAttributeNames: { '#profile': 'profile' },
    },
  }

  async function transact(...TransactItems: Write[]) {
    try {
      await client.send(new TransactWriteCommand({ TransactItems }))
    } catch (cause) {
      if (
        cause instanceof TransactionCanceledException &&
        cause.CancellationReasons?.some(({ Code }) =>
          ['ConditionalCheckFailed', 'TransactionConflict'].includes(Code ?? ''),
        )
      )
        conflict()
      throw cause
    }
  }

  async function get(Key: Key) {
    const result = await client.send(new GetCommand({ TableName, Key, ConsistentRead: true }))
    return result.Item as Item | undefined
  }

  async function profile(): Promise<ProfileState> {
    const item = await get(profileKey)
    if (item?.deleting) return { deleting: true }
    if (item?.profile && item.version !== undefined)
      return { profile: item.profile, version: item.version, deleting: false }
    return null
  }

  async function* query(prefix: string, upper?: string) {
    let cursor: QueryCommandInput['ExclusiveStartKey']
    do {
      const result = await client.send(
        new QueryCommand({
          TableName,
          ConsistentRead: true,
          KeyConditionExpression: upper
            ? 'pk = :owner AND sk BETWEEN :start AND :end'
            : 'pk = :owner AND begins_with(sk, :start)',
          ExpressionAttributeValues: {
            ':owner': pk,
            ':start': prefix,
            ...(upper ? { ':end': upper } : {}),
          },
          ExclusiveStartKey: cursor,
          Limit: 100,
        }),
      )
      yield (result.Items ?? []) as Item[]
      cursor = result.LastEvaluatedKey
    } while (cursor)
  }

  async function drain(prefix?: string) {
    // Re-query the first surviving page so an interruption can resume without a cursor.
    for (let batch = 0; batch < 8; batch++) {
      const result = await client.send(
        new QueryCommand({
          TableName,
          ConsistentRead: true,
          KeyConditionExpression: prefix
            ? 'pk = :owner AND begins_with(sk, :prefix)'
            : 'pk = :owner AND sk < :profile',
          ExpressionAttributeValues: prefix
            ? { ':owner': pk, ':prefix': prefix }
            : { ':owner': pk, ':profile': 'PROFILE' },
          ProjectionExpression: 'pk, sk',
          Limit: 16,
        }),
      )
      if (!result.Items?.length) return
      await transact(
        ...result.Items.map(({ sk }) => ({ Delete: { TableName, Key: key(sk as string) } })),
      )
      if (!result.LastEvaluatedKey) return
    }
    throw new Failure(503, 'Cleanup is still in progress. Retry to continue.')
  }

  function release(username: string): Write {
    return {
      Delete: {
        TableName,
        Key: usernameKey(username),
        ConditionExpression: '#owner = :owner',
        ExpressionAttributeNames: { '#owner': 'owner' },
        ExpressionAttributeValues: { ':owner': pk },
      },
    }
  }

  function replaceProfile(item: Item, previous: ProfileState): Write {
    return {
      Put: {
        TableName,
        Item: item,
        ...(previous && !previous.deleting
          ? {
              ConditionExpression: '#version = :version AND attribute_not_exists(deleting)',
              ExpressionAttributeNames: { '#version': 'version' },
              ExpressionAttributeValues: { ':version': previous.version },
            }
          : { ConditionExpression: available }),
      },
    }
  }

  function replaceApp(item: Item, expected: number): Write {
    return {
      Put: {
        TableName,
        Item: item,
        ...(expected
          ? {
              ConditionExpression: '#version = :expected AND attribute_not_exists(deleted)',
              ExpressionAttributeNames: { '#version': 'version' },
              ExpressionAttributeValues: { ':expected': expected },
            }
          : { ConditionExpression: available }),
      },
    }
  }

  return {
    profile,
    async saveProfile(next, previous) {
      if (previous?.deleting) conflict()
      const writes = [
        replaceProfile(
          { ...profileKey, profile: next, version: (previous?.version ?? 0) + 1 },
          previous,
        ),
      ]
      if (previous?.profile.username !== next.username) {
        writes.push({
          Put: {
            TableName,
            Item: { ...usernameKey(next.username), owner: pk },
            ConditionExpression: available,
          },
        })
        if (previous) writes.push(release(previous.profile.username))
      }
      await transact(...writes)
    },
    async get(id) {
      const item = await get(key(appKey(id)))
      return item?.deleted ? 'deleted' : item?.record
    },
    async list() {
      const records: ApplicationSnapshot[] = []
      for await (const page of query('APP#'))
        for (const { record } of page) if (record) records.push(record)
      return records
    },
    async history(id, version) {
      const events: EventItem[] = []
      for await (const page of query(eventPrefix(id), eventKey(id, version)))
        for (const { event } of page) if (event) events.push(event)
      return events
    },
    async save(record, expected, event) {
      const writes = [
        active,
        replaceApp({ ...key(appKey(record.id)), version: record.version, record }, expected),
      ]
      if (event)
        writes.push({
          Put: {
            TableName,
            Item: { ...key(eventKey(record.id, record.version)), event },
            ConditionExpression: available,
          },
        })
      await transact(...writes)
    },
    async markDeleted(id, expected) {
      await transact(active, replaceApp({ ...key(appKey(id)), deleted: true }, expected))
    },
    clearHistory: (id) => drain(eventPrefix(id)),
    async erase() {
      const previous = await profile()
      if (!previous?.deleting) {
        const writes = [replaceProfile({ ...profileKey, deleting: true }, previous)]
        if (previous) writes.push(release(previous.profile.username))
        await transact(...writes)
      }
      // The permanent content-free lock permits cleanup retries and fences in-flight writers.
      await drain()
    },
  }
}
