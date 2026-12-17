import { randomUUID } from 'node:crypto'
import { TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import {
  BatchWriteCommand,
  type BatchWriteCommandInput,
  DeleteCommand,
  type DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  type QueryCommandInput,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import {
  listFields,
  type ApplicationListItem,
  type ApplicationSnapshot,
  type EventItem,
  type Profile,
} from '../../shared/model.ts'
import { isRetryable, retry, retryPage, unprocessed } from './retry.ts'
import { conflict, Failure, type Db, type ProfileState } from './store.ts'

type Write = NonNullable<TransactWriteCommandInput['TransactItems']>[number]
type RestoreAdapter = Db & { reconcileRestoredOwner: () => Promise<void> }
type Key = { pk: string; sk: string }
type Item = Key & {
  profile?: Profile
  version?: number
  deleting?: boolean
  deleted?: boolean
  record?: ApplicationSnapshot
  event?: EventItem
}

const appKey = (id: string) => 'APP#' + id
const workKey = (id: string) => 'PURGE#' + id
const eventPrefix = (id: string) => 'EVENT#' + id + '#'
const eventKey = (id: string, version: number) =>
  eventPrefix(id) + String(version).padStart(16, '0')

export function dynamo(
  client: DynamoDBDocumentClient,
  TableName: string,
  Control: string,
  sub: string,
): RestoreAdapter {
  if (TableName === Control) throw Error('Workspace and deletion ledger must be separate')
  const pk = 'USER#' + sub
  const key = (sk: string): Key => ({ pk, sk })
  const profileKey = key('PROFILE')
  const retiredKey = key('ACCOUNT_DELETED')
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
    // Reuse the token when AWS may already have committed the same request.
    const command = new TransactWriteCommand({ TransactItems, ClientRequestToken: randomUUID() })
    try {
      await retry(() => client.send(command))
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

  async function get(Key: Key, table = TableName) {
    const result = await retry(() =>
      client.send(new GetCommand({ TableName: table, Key, ConsistentRead: true })),
    )
    return result.Item as Item | undefined
  }

  async function dataProfile(): Promise<ProfileState> {
    const item = await get(profileKey)
    if (item?.deleting) return { deleting: true }
    if (item?.profile && item.version !== undefined)
      return { profile: item.profile, version: item.version, deleting: false }
    return null
  }

  async function profile(): Promise<ProfileState> {
    const [current, retired] = await Promise.all([dataProfile(), get(retiredKey, Control)])
    return retired ? { deleting: true } : current
  }

  async function* query(prefix: string, upper?: string, table = TableName, keysOnly = false) {
    let cursor: QueryCommandInput['ExclusiveStartKey']
    do {
      const result = await retryPage(100, (Limit) =>
        client.send(
          new QueryCommand({
            TableName: table,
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
            ...(keysOnly ? { ProjectionExpression: 'pk, sk' } : {}),
            Limit,
          }),
        ),
      )
      yield (result.Items ?? []) as Item[]
      cursor = result.LastEvaluatedKey
    } while (cursor)
  }

  const absentFromLedger = (Key: Key): Write => ({
    ConditionCheck: { TableName: Control, Key, ConditionExpression: available },
  })
  const ledgerRecord = (Key: Key): Write => ({
    Put: { TableName: Control, Item: Key, ConditionExpression: available },
  })

  async function deleteKeys(keys: Key[]) {
    let remaining: BatchWriteCommandInput['RequestItems'] = {
      [TableName]: keys.map((Key) => ({ DeleteRequest: { Key } })),
    }
    await retry(async () => {
      const result = await client.send(new BatchWriteCommand({ RequestItems: remaining }))
      if (result.UnprocessedItems?.[TableName]?.length) {
        remaining = result.UnprocessedItems
        throw unprocessed()
      }
    })
  }

  async function drain(prefix?: string, batches = 6) {
    // Read from the first surviving key after each batch. Retrying after a process
    // restart never depends on an in-memory cursor.
    for (let batch = 0; batch < batches; batch++) {
      const result = await retryPage(4, (Limit) =>
        client.send(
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
            Limit,
          }),
        ),
      )
      if (!result.Items?.length) return true
      await deleteKeys(result.Items.map(({ sk }) => key(sk as string)))
      if (!result.LastEvaluatedKey) return true
    }
    return false
  }

  async function readPage(after?: string, project = false) {
    if (await get(retiredKey, Control)) return { records: [] as ApplicationSnapshot[] }
    const recordNames = Object.fromEntries(listFields.map((field, index) => ['#f' + index, field]))
    const result = await retryPage(60, (Limit) =>
      client.send(
        new QueryCommand({
          TableName,
          ConsistentRead: true,
          KeyConditionExpression: 'pk = :owner AND begins_with(sk, :app)',
          ExpressionAttributeValues: { ':owner': pk, ':app': 'APP#' },
          ExclusiveStartKey: after ? key(appKey(after)) : undefined,
          Limit,
          ...(project
            ? {
                ProjectionExpression:
                  'sk, ' +
                  Object.keys(recordNames)
                    .map((name) => '#record.' + name)
                    .join(', '),
                ExpressionAttributeNames: { '#record': 'record', ...recordNames },
              }
            : {}),
        }),
      ),
    )
    const items = (result.Items ?? []) as Item[]
    const hidden = new Set<string>()
    if (items.length > 0)
      for await (const page of query(items[0].sk, items[items.length - 1].sk, Control, true))
        for (const { sk } of page) hidden.add(sk)
    if (await get(retiredKey, Control)) return { records: [] as ApplicationSnapshot[] }
    const next = result.LastEvaluatedKey?.sk as string | undefined
    return {
      records: items.flatMap(({ sk, record }) => (record && !hidden.has(sk) ? [record] : [])),
      cursor: next?.slice('APP#'.length),
    }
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

  const adapter: RestoreAdapter = {
    profile,
    async saveProfile(next, previous) {
      if (previous?.deleting) conflict()
      const writes = [
        absentFromLedger(retiredKey),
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
      if (await get(retiredKey, Control)) return undefined
      const item = await get(key(appKey(id)))
      return (await get(key(appKey(id)), Control)) || item?.deleted ? 'deleted' : item?.record
    },
    async list() {
      const records: ApplicationListItem[] = []
      let cursor: string | undefined
      do {
        const page = await readPage(cursor, true)
        records.push(...page.records)
        cursor = page.cursor
      } while (cursor)
      if (await get(retiredKey, Control)) return []
      return records
    },
    exportPage: readPage,
    async history(id, version) {
      if ((await get(retiredKey, Control)) || (await get(key(appKey(id)), Control))) return []
      const events: EventItem[] = []
      for await (const page of query(eventPrefix(id), eventKey(id, version)))
        for (const { event } of page) if (event) events.push(event)
      return events
    },
    async save(record, expected, event) {
      const writes = [
        active,
        absentFromLedger(retiredKey),
        absentFromLedger(key(appKey(record.id))),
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
      // Fence writes and commit the PII-free work item in the same transaction.
      await transact(
        active,
        {
          ConditionCheck: {
            TableName,
            Key: key(appKey(id)),
            ConditionExpression: '#version = :expected AND attribute_not_exists(deleted)',
            ExpressionAttributeNames: { '#version': 'version' },
            ExpressionAttributeValues: { ':expected': expected },
          },
        },
        ledgerRecord(key(appKey(id))),
        ledgerRecord(key(workKey(id))),
      )
    },
    async clearHistory(id) {
      if (!(await get(key(workKey(id)), Control))) return true
      if (!(await get(key(appKey(id)), Control))) throw Error('Missing deletion marker')
      try {
        if (await get(key(appKey(id)))) await deleteKeys([key(appKey(id))])
        if (!(await drain(eventPrefix(id), 2))) return false
        await retry(() =>
          client.send(new DeleteCommand({ TableName: Control, Key: key(workKey(id)) })),
        )
        return true
      } catch (error) {
        if (isRetryable(error)) return false
        throw error
      }
    },
    async pendingDeletion() {
      const result = await retry(() =>
        client.send(
          new QueryCommand({
            TableName: Control,
            ConsistentRead: true,
            KeyConditionExpression: 'pk = :owner AND begins_with(sk, :work)',
            ExpressionAttributeValues: { ':owner': pk, ':work': 'PURGE#' },
            Limit: 1,
            ProjectionExpression: 'sk',
          }),
        ),
      )
      return (result.Items?.[0]?.sk as string | undefined)?.slice('PURGE#'.length)
    },
    async erase() {
      const [previous, retired] = await Promise.all([dataProfile(), get(retiredKey, Control)])
      if (!previous?.deleting) {
        const writes = [replaceProfile({ ...profileKey, deleting: true }, previous)]
        if (previous) writes.push(release(previous.profile.username))
        if (!retired) writes.push(ledgerRecord(retiredKey))
        await transact(...writes)
      } else if (!retired) {
        await transact(ledgerRecord(retiredKey))
      }
      // The permanent content-free lock permits cleanup retries and fences in-flight writers.
      if (!(await drain()))
        throw new Failure(503, 'Cleanup is still in progress. Retry to continue.')
    },
    // Offline recovery only. Reconciliation never acknowledges a live purge
    // job or replaces the authoritative ledger.
    async reconcileRestoredOwner() {
      if (await get(retiredKey, Control)) {
        await adapter.erase()
        return
      }
      for await (const page of query('APP#', undefined, Control, true))
        for (const { sk } of page) {
          if (await get(key(sk))) await deleteKeys([key(sk)])
          if (!(await drain(eventPrefix(sk.slice(4)))))
            throw new Failure(
              503,
              'Restore reconciliation is still in progress. Retry to continue.',
            )
        }
    },
  }
  return adapter
}
