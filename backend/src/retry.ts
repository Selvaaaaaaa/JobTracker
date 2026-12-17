import { setTimeout as delay } from 'node:timers/promises'

const capacityErrors = new Set([
  'ProvisionedThroughputExceededException',
  'ThrottlingException',
  'RequestLimitExceeded',
  'TransactionInProgressException',
  'InternalServerError',
  'ServiceUnavailable',
  'TimeoutError',
])

export function isRetryable(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (capacityErrors.has(error.name)) return true
  if (error.name !== 'TransactionCanceledException' || !('CancellationReasons' in error))
    return false
  const reasons = error.CancellationReasons as { Code?: string }[] | undefined
  return (
    reasons?.some(
      ({ Code }) => Code === 'ProvisionedThroughputExceeded' || Code === 'ThrottlingError',
    ) === true &&
    !reasons.some(({ Code }) => Code === 'ConditionalCheckFailed' || Code === 'TransactionConflict')
  )
}

// Full jitter and a bounded retry budget. SDK retries are disabled for these requests.
export async function retry<T>(
  operation: () => Promise<T>,
  sleep: (milliseconds: number) => Promise<unknown> = delay,
  random: () => number = Math.random,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      if (attempt === 3 || !isRetryable(error)) throw error
      await sleep(Math.floor(random() * 150 * 2 ** attempt))
    }
  }
}

export function unprocessed(): Error {
  return Object.assign(new Error('Capacity temporarily unavailable.'), {
    name: 'ThrottlingException',
  })
}

export function retryPage<T>(
  maximum: number,
  operation: (limit: number) => Promise<T>,
): Promise<T> {
  let limit = maximum
  return retry(async () => {
    try {
      return await operation(limit)
    } catch (error) {
      if (isRetryable(error)) limit = Math.max(1, Math.floor(limit / 4))
      throw error
    }
  })
}
