import { describe, expect, it, vi } from 'vitest'

vi.mock('../network-connections.ts', () => ({}))
vi.mock('../settings.ts', () => ({}))

import { parseNetworkFilters } from './network'

const NOW = Date.UTC(2026, 11, 15, 12)
const parse = (query: string) => parseNetworkFilters(new URLSearchParams(query), NOW)

describe('parseNetworkFilters', () => {
  it('resolves rolling timeframes and reads set filters', () => {
    const filters = parse('timeframe=1h&key=key_a&key=none&outcome_not=ok&port=443&host=%20github%20')
    expect(filters).toMatchObject({
      from: NOW - 3_600_000,
      to: NOW + 1,
      host: 'github',
      keys: { mode: 'include', values: ['key_a', 'none'] },
      outcomes: { mode: 'exclude', values: ['ok'] },
      ports: { mode: 'include', values: ['443'] },
    })
  })

  it('treats `all` as unbounded and an empty include as nothing selected', () => {
    expect(parse('timeframe=all&outcome=')).toMatchObject({
      from: undefined,
      to: undefined,
      outcomes: { mode: 'include', values: [] },
    })
  })

  it('only enables exact host matching when requested', () => {
    expect(parse('host=example&targetHost_not=api.example.com&targetHost_not=cdn.example.com')).toMatchObject({
      host: 'example',
      hosts: { mode: 'exclude', values: ['api.example.com', 'cdn.example.com'] },
    })
    expect(parse('host=example.com')).toMatchObject({ hostExact: false })
    expect(parse('host=example.com&hostExact=true')).toMatchObject({ host: 'example.com', hostExact: true })
  })

  it('rejects unknown outcomes, bad ports and malformed ranges', async () => {
    for (const query of ['outcome=nope', 'port=https', 'ranges=nope', 'timeframe=custom&from=5&to=1']) {
      const result = parse(query)
      expect(result).toBeInstanceOf(Response)
      expect((result as Response).status).toBe(400)
    }
  })
})
