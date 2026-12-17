import { spawn, spawnSync } from 'node:child_process'
import console from 'node:console'
import { once } from 'node:events'
import { mkdir, access } from 'node:fs/promises'
import { connect } from 'node:net'
import { delimiter, join, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

const javaMode = process.argv.includes('--java')
const databaseOnly = process.argv.includes('--database-only')
const localPort = 8765
let java
let vite

function socketReady() {
  return new Promise((done) => {
    const socket = connect({ port: localPort, host: '127.0.0.1' })
    socket.once('connect', () => {
      socket.destroy()
      done(true)
    })
    socket.once('error', () => done(false))
    socket.setTimeout(300, () => {
      socket.destroy()
      done(false)
    })
  })
}

function stop() {
  vite?.kill()
  java?.kill()
}

async function database() {
  if (javaMode) {
    if (await socketReady())
      throw Error('Port 8765 is already in use. Stop the other local emulator first.')
    const emulator = resolve(process.env.JOBTRACKER_DYNAMODB_JAR_DIR ?? '.tools/dynamodb-local')
    const jar = join(emulator, 'DynamoDBLocal.jar')
    await access(jar).catch(() => {
      throw Error('Download DynamoDB Local or start the Docker Compose database.')
    })
    const data = resolve('.local-data/dynamodb')
    await mkdir(data, { recursive: true })
    const classpath = [jar, join(emulator, 'DynamoDBLocal_lib', '*')].join(delimiter)
    const launcher = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java'
    java = spawn(
      launcher,
      [
        '--enable-native-access=ALL-UNNAMED',
        '-Djava.library.path=' + join(emulator, 'DynamoDBLocal_lib'),
        '-cp',
        classpath,
        resolve('local/DynamoLoopback.java'),
        '-port',
        String(localPort),
        '-sharedDb',
        '-dbPath',
        data,
        '-disableTelemetry',
      ],
      { stdio: 'inherit', windowsHide: true },
    )
    await once(java, 'spawn')
  } else {
    const run = spawnSync('docker', ['compose', 'up', '-d', '--build', '--wait', 'dynamodb'], {
      stdio: 'inherit',
      windowsHide: true,
    })
    if (run.status !== 0)
      throw Error(
        'Start Docker Desktop, or use npm run dev -- --java with DynamoDB Local installed.',
      )
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    if (java?.exitCode !== undefined && java.exitCode !== null) break
    if (await socketReady()) return
    await delay(500)
  }
  throw Error('DynamoDB Local failed to listen on port 8765.')
}

process.once('SIGINT', stop)
process.once('SIGTERM', stop)
try {
  await database()
  if (databaseOnly) {
    if (java) await once(java, 'exit')
  } else {
    vite = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js', '--config', 'local/vite.config.ts'],
      {
        stdio: 'inherit',
        windowsHide: true,
      },
    )
    const [code] = await once(vite, 'exit')
    process.exitCode = code ?? 0
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not start JobTracker.')
  process.exitCode = 1
} finally {
  stop()
}
