import { describe, expect, it } from 'vitest'
import { networkQueryFromSearch, validateNetworkSearch } from './networkSearch'

describe('validateNetworkSearch', () => {
  it('defaults to the last hour and drops invalid values', () => {
    expect(validateNetworkSearch({ timeframe: 'nope', net: 'req_123', host: '' })).toMatchObject({
      timeframe: '1h',
      net: undefined,
      host: undefined,
    })
  })

  it('keeps router-parsed numeric ports and an explicit empty selection', () => {
    expect(validateNetworkSearch({ port: [443, '8443'], outcome: [], targetHost: [] })).toMatchObject({
      port: ['443', '8443'],
      outcome: [],
      targetHost: [],
    })
  })

  it('keeps exact matching with its host and drops orphaned flags', () => {
    for (const hostExact of [true, 'true']) {
      const search = validateNetworkSearch({ host: 'api.example.com', hostExact })
      expect(networkQueryFromSearch(search)).toMatchObject({ host: 'api.example.com', hostExact: true })
    }
    expect(validateNetworkSearch({ hostExact: true }).hostExact).toBeUndefined()
    expect(validateNetworkSearch({ host: 'api', hostExact: 'false' }).hostExact).toBeUndefined()
  })

  it('maps the search to API set filters', () => {
    const query = networkQueryFromSearch(
      validateNetworkSearch({ key_not: ['none'], outcome: ['denied'], targetHost_not: ['api.example.com'] }),
    )
    expect(query.keyFilter).toEqual({ mode: 'exclude', values: ['none'] })
    expect(query.outcomeFilter).toEqual({ mode: 'include', values: ['denied'] })
    expect(query.hostFilter).toEqual({ mode: 'exclude', values: ['api.example.com'] })
    expect(query.portFilter).toEqual({ mode: 'exclude', values: [] })
  })

  it('hides the default hosts until the user picks hosts', () => {
    expect(networkQueryFromSearch(validateNetworkSearch({})).hostFilter).toEqual({
      mode: 'exclude',
      values: ['api.anthropic.com', 'chatgpt.com'],
    })
    expect(networkQueryFromSearch(validateNetworkSearch({ targetHost_not: [] })).hostFilter).toEqual({
      mode: 'exclude',
      values: [],
    })
    expect(networkQueryFromSearch(validateNetworkSearch({ host: 'chatgpt.com', hostExact: true })).hostFilter).toEqual({
      mode: 'exclude',
      values: [],
    })
  })
})
