import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import type { PostConfirmationTriggerEvent } from 'aws-lambda'
import { z } from 'zod'
import { sessionRevocations, type Sessions } from './session'

export function passwordReset(
  revokeThrough: Sessions['revokeThrough'],
  now: () => number = Date.now,
) {
  return async (event: PostConfirmationTriggerEvent) => {
    if (event.triggerSource === 'PostConfirmation_ConfirmForgotPassword') {
      const sub = z.uuid().parse(event.request.userAttributes.sub)
      await revokeThrough(sub, Math.floor(now() / 1000))
    }
    return event
  }
}

const client = DynamoDBDocumentClient.from(
  new DynamoDBClient({
    maxAttempts: 1,
    requestHandler: { connectionTimeout: 600, requestTimeout: 850 },
  }),
)
export async function handler(event: PostConfirmationTriggerEvent) {
  const table = process.env.CONTROL_TABLE_NAME
  if (!table) throw Error('Missing revocation table')
  return passwordReset(sessionRevocations(client, table).revokeThrough)(event)
}
