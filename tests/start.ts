import { createServer } from 'vite'
export default async function start() {
  const server = await createServer({ configFile: 'tests/preview.ts', server: { watch: null } })
  await server.listen()
  return () => server.close()
}
