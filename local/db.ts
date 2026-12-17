import {
  CreateTableCommand,
  DynamoDBClient,
  ResourceInUseException,
  ConditionalCheckFailedException,
} from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  type ScanCommandInput,
} from '@aws-sdk/lib-dynamodb'

export const localTable = 'JobTrackerLocal'
export const localControl = 'JobTrackerLocalControl'
export const localOrigin = 'http://127.0.0.1:5174'
export function localClient(port = 8765) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Invalid local DynamoDB port.')
  const raw = new DynamoDBClient({
    endpoint: 'http://127.0.0.1:' + port,
    region: 'ap-south-1',
    credentials: { accessKeyId: 'DynamoLocal', secretAccessKey: 'DynamoLocal' },
    maxAttempts: 1,
    requestHandler: { requestTimeout: 4000, connectionTimeout: 1000, throwOnRequestTimeout: true },
  })
  return { raw, document: DynamoDBDocumentClient.from(raw) }
}

export async function createLocalTable(raw: DynamoDBClient, TableName: string) {
  try {
    await raw.send(
      new CreateTableCommand({
        TableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
      }),
    )
  } catch (cause) {
    if (!(cause instanceof ResourceInUseException)) throw cause
  }
}

export async function copyLegacyDeletionMarkers(client: DynamoDBDocumentClient) {
  const checkpoint = { pk: 'LOCAL_SCHEMA', sk: 'DELETION_LEDGER_V1' }
  const TableName = localControl
  if (
    (await client.send(new GetCommand({ TableName, Key: checkpoint, ConsistentRead: true }))).Item
  )
    return
  let cursor: ScanCommandInput['ExclusiveStartKey']
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: localTable,
        ConsistentRead: true,
        FilterExpression: 'begins_with(pk, :user) AND (deleted = :yes OR deleting = :yes)',
        ExpressionAttributeValues: { ':user': 'USER#', ':yes': true },
        ProjectionExpression: 'pk, sk, deleted, deleting',
        ExclusiveStartKey: cursor,
      }),
    )
    for (const item of page.Items ?? []) {
      const keys =
        item.deleting && item.sk === 'PROFILE'
          ? ['ACCOUNT_DELETED']
          : item.deleted && typeof item.sk === 'string' && item.sk.startsWith('APP#')
            ? [item.sk, 'PURGE#' + item.sk.slice(4)]
            : []
      for (const sk of keys) {
        try {
          await client.send(
            new PutCommand({
              TableName,
              Item: { pk: item.pk, sk },
              ConditionExpression: 'attribute_not_exists(pk)',
            }),
          )
        } catch (error) {
          if (!(error instanceof ConditionalCheckFailedException)) throw error
        }
      }
    }
    cursor = page.LastEvaluatedKey
  } while (cursor)
  await client.send(new PutCommand({ TableName, Item: checkpoint }))
}
