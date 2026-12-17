import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { retry } from './retry'

export type Sessions = {
  revoked: (id: string) => Promise<boolean>
  revoke: (id: string) => Promise<void>
  cutoff: (sub: string) => Promise<number>
  revokeThrough: (sub: string, seconds: number) => Promise<void>
}

export function sessionRevocations(client: DynamoDBDocumentClient, TableName: string): Sessions {
  const familyKey = (id: string) => ({ pk: 'SESSION#' + id, sk: 'REVOKED' })
  const ownerKey = (sub: string) => ({ pk: 'USER#' + sub, sk: 'AUTH_CUTOFF' })
  return {
    async revoked(id) {
      const result = await retry(() =>
        client.send(new GetCommand({ TableName, Key: familyKey(id), ConsistentRead: true })),
      )
      return Boolean(result.Item)
    },
    async revoke(id) {
      // Outlives the app client's refresh lifetime plus access-token validity.
      const Item = { ...familyKey(id), expiresAt: Math.floor(Date.now() / 1000) + 7200 }
      await retry(() => client.send(new PutCommand({ TableName, Item })))
    },
    async cutoff(sub) {
      const { Item } = await retry(() =>
        client.send(new GetCommand({ TableName, Key: ownerKey(sub), ConsistentRead: true })),
      )
      if (!Item) return 0
      if (!Number.isSafeInteger(Item.cutoff) || Item.cutoff < 0)
        throw Error('Invalid session revocation state')
      return Item.cutoff as number
    },
    async revokeThrough(sub, seconds) {
      if (!Number.isSafeInteger(seconds) || seconds <= 0) throw Error('Invalid cutoff')
      const command = new UpdateCommand({
        TableName,
        Key: ownerKey(sub),
        UpdateExpression: 'SET #cutoff = :seconds',
        ConditionExpression: 'attribute_not_exists(#cutoff) OR #cutoff < :seconds',
        ExpressionAttributeNames: { '#cutoff': 'cutoff' },
        ExpressionAttributeValues: { ':seconds': seconds },
      })
      try {
        await retry(() => client.send(command))
      } catch (error) {
        if (!(error instanceof ConditionalCheckFailedException)) throw error
      }
    },
  }
}
