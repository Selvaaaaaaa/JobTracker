import { expect, it, vi } from 'vitest'
import { retry, retryPage, unprocessed } from '../backend/src/retry'

it('backs off with jitter and stops at the retry budget', async () => {
  const sleep = vi.fn(async () => {})
  const operation = vi.fn(async () => {
    throw unprocessed()
  })
  await expect(retry(operation, sleep, () => 0.5)).rejects.toMatchObject({
    name: 'ThrottlingException',
  })
  expect(operation).toHaveBeenCalledTimes(4)
  expect(sleep.mock.calls).toEqual([[75], [150], [300]])
})

it('shrinks a throttled query while its caller keeps the same cursor', async () => {
  const limits: number[] = []
  await expect(
    retryPage(60, async (limit) => {
      limits.push(limit)
      if (limit > 1) throw unprocessed()
      return { cursor: 'same-next-key' }
    }),
  ).resolves.toEqual({ cursor: 'same-next-key' })
  expect(limits).toEqual([60, 15, 3, 1])
})

it('retries throttled transactions but does not retry stale writes as capacity failures', async () => {
  const sleep = vi.fn(async () => {})
  const denied = Object.assign(new Error('Conditional'), {
    name: 'TransactionCanceledException',
    CancellationReasons: [{ Code: 'ThrottlingError' }, { Code: 'ConditionalCheckFailed' }],
  })
  const operation = vi.fn(async () => 'saved').mockRejectedValueOnce(unprocessed())
  await expect(retry(operation, sleep, () => 0.25)).resolves.toBe('saved')
  await expect(
    retry(async () => {
      throw denied
    }, sleep),
  ).rejects.toBe(denied)
  expect(sleep).toHaveBeenCalledTimes(1)
})
