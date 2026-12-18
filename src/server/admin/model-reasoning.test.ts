import { afterEach, expect, it, vi } from 'vitest'
import * as v from 'valibot'
import { ModelsResponseSchema } from '../../lib/schemas/model'
import { modelRoutes } from './routes/models.ts'

vi.mock('../model-specs.ts', () => ({}))
vi.mock('../model-activity.ts', () => ({}))
vi.mock('./analytics.ts', () => ({}))

afterEach(() => vi.unstubAllGlobals())

async function read(path: string) {
  const route = modelRoutes.find((r) => r.method === 'GET' && r.pattern.test(path))!
  const response = await route.handler(new Request(`http://localhost${path}`), path.match(route.pattern)!)
  expect(response.status).toBe(200)
  return response.json()
}

const local = { id: 'm', object: 'model', created: 0, owned_by: 'llama-swap' }

function upstream(models: object[], ready = false, unloaded = false) {
  const paths: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const { pathname, search } = new URL(url)
    paths.push(pathname + search)
    if (pathname === '/v1/models') return Response.json({ object: 'list', data: models })
    if (pathname === '/running') {
      const row = { model: 'm', state: 'ready', ttl: 30, name: '', description: '', proxy: '', cmd: '' }
      return Response.json({ running: ready ? [row] : [] })
    }
    if (pathname === '/props') {
      if (unloaded) return new Response('Model is no longer loaded', { status: 409 })
      return Response.json({ chat_template_caps: { reasoning_effort_levels: ['medium'] } })
    }
    throw new Error(`Unexpected request ${url}`)
  })
  return paths
}

it('passes ordered v284 levels through the model list and reads stopped and peer levels without probing', async () => {
  const paths = upstream([
    { ...local, reasoning: { supported_efforts: ['low', 'custom', 'low'] } },
    { ...local, id: 'p/m', meta: { llamaswap: { peerID: 'p', reasoning: { supported: true, efforts: ['xhigh'] } } } },
  ])
  const { models } = v.parse(ModelsResponseSchema, await read('/api/models'))
  expect(models.map((m) => m.capabilities.reasoningEffortLevels)).toEqual([['low', 'custom'], ['xhigh']])
  expect(await read('/api/models/m/reasoning-effort')).toEqual({ levels: ['low', 'custom'] })
  expect(await read('/api/models/p%2Fm/reasoning-effort')).toEqual({ levels: ['xhigh'] })
  expect(paths).toEqual(['/v1/models', '/running', '/v1/models', '/v1/models'])
})

it('ignores malformed metadata and only checks props for ready local models', async () => {
  const paths = upstream([
    { ...local, reasoning: { supported_efforts: [1] }, meta: { llamaswap: { reasoning: 'custom' } } },
    { ...local, id: 'p', meta: { llamaswap: { peerID: 'peer' } } },
  ])
  expect(await read('/api/models/m/reasoning-effort')).toEqual({ levels: null })
  expect(await read('/api/models/p/reasoning-effort')).toEqual({ levels: null })
  expect(paths).toEqual(['/v1/models', '/running', '/v1/models'])
})

it('uses the v272 template fallback with autoload disabled', async () => {
  const paths = upstream([local], true)
  expect(await read('/api/models/m/reasoning-effort')).toEqual({ levels: ['medium'] })
  expect(paths).toEqual(['/v1/models', '/running', '/props?model=m&autoload=false'])
})

it('leaves levels unknown if the model unloads after the ready check', async () => {
  const paths = upstream([local], true, true)
  expect(await read('/api/models/m/reasoning-effort')).toEqual({ levels: null })
  expect(paths.at(-1)).toBe('/props?model=m&autoload=false')
})
