export const fixturePort = Number(process.env.JOBTRACKER_FIXTURE_PORT ?? '5175')
if (!Number.isInteger(fixturePort) || fixturePort < 1024 || fixturePort > 65535)
  throw Error('Invalid fixture port')
export const fixtureOrigin = 'http://127.0.0.1:' + fixturePort
