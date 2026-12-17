import { CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda'
import { CognitoJwtVerifier } from 'aws-jwt-verify'
import { Readable } from 'node:stream'
import { authenticate } from './auth'
import { dynamo } from './dynamo'
import { sessionRevocations } from './session'
import { api, type Authenticate } from './http'

export function gateway(auth: Authenticate, origin: string) {
  const handle = api(auth, origin)
  return async (
    event: APIGatewayProxyEventV2WithJWTAuthorizer,
  ): Promise<APIGatewayProxyStructuredResultV2> => {
    const headers: Record<string, string> = {}
    let statusCode = 500
    let body = ''
    if (
      event.version !== '2.0' ||
      !event.requestContext?.http ||
      !event.requestContext?.authorizer?.jwt?.claims?.sub ||
      !/^\/api\/v1\//.test(event.rawPath)
    )
      return {
        statusCode: 401,
        headers: { 'Cache-Control': 'no-store' },
        body: '{"error":"Sign in required."}',
      }
    const input = Object.assign(
      Readable.from(
        event.body ? [Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')] : [],
      ),
      {
        method: event.requestContext.http.method,
        url: event.rawPath + (event.rawQueryString ? '?' + event.rawQueryString : ''),
        headers: Object.fromEntries(
          Object.entries(event.headers).map(([k, v]) => [k.toLowerCase(), v]),
        ),
      },
    )
    await handle(input, {
      setHeader(name, value) {
        headers[name] = value
      },
      writeHead(status, values) {
        statusCode = status
        Object.assign(headers, values)
      },
      end(value) {
        body = value
      },
    })
    return { statusCode, headers, body }
  }
}

function configure() {
  const { USER_POOL_ID, USER_POOL_CLIENT_ID, TABLE_NAME, CONTROL_TABLE_NAME, JOBTRACKER_ORIGIN } =
    process.env
  if (
    !USER_POOL_ID ||
    !USER_POOL_CLIENT_ID ||
    !TABLE_NAME ||
    !CONTROL_TABLE_NAME ||
    TABLE_NAME === CONTROL_TABLE_NAME ||
    !JOBTRACKER_ORIGIN?.startsWith('https://')
  )
    throw new Error('Invalid runtime configuration')
  const verifier = CognitoJwtVerifier.create({
    userPoolId: USER_POOL_ID,
    clientId: USER_POOL_CLIENT_ID,
    tokenUse: 'access',
  })
  const cognito = new CognitoIdentityProviderClient({ maxAttempts: 2 })
  const ddb = DynamoDBDocumentClient.from(
    new DynamoDBClient({
      maxAttempts: 1,
      requestHandler: { connectionTimeout: 900, requestTimeout: 2000 },
    }),
  )
  return gateway(
    authenticate(
      (token) => verifier.verify(token),
      cognito,
      USER_POOL_CLIENT_ID,
      USER_POOL_ID,
      (sub) => dynamo(ddb, TABLE_NAME, CONTROL_TABLE_NAME, sub),
      sessionRevocations(ddb, CONTROL_TABLE_NAME),
    ),
    JOBTRACKER_ORIGIN,
  )
}

let configured: ReturnType<typeof configure> | undefined

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer) {
  configured ??= configure()
  return configured(event)
}
