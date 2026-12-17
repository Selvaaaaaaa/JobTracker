import {
  CreateTableCommand,
  DynamoDBClient,
  ResourceInUseException,
} from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'

export const localTable = 'JobTrackerLocal'
export const localOrigin = 'http://127.0.0.1:5174'
const endpoint = 'http://127.0.0.1:8765'

export function localClient() {
  const raw = new DynamoDBClient({
    endpoint,
    region: 'ap-south-1',
    credentials: { accessKeyId: 'DynamoLocal', secretAccessKey: 'DynamoLocal' },
    maxAttempts: 1,
    requestHandler: { requestTimeout: 3000, connectionTimeout: 1000 },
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
