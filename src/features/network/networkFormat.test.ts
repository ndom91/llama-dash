import { describe, expect, it } from 'vitest'
import { formatTunnelDuration, outcomeTone, parsePortList } from './networkFormat'

describe('networkFormat', () => {
  it('formats tunnel durations like the design', () => {
    expect(formatTunnelDuration(812)).toBe('812ms')
    expect(formatTunnelDuration(3_100)).toBe('3.1s')
    expect(formatTunnelDuration(105_000)).toBe('1m 45s')
    expect(formatTunnelDuration(600_000)).toBe('10m 00s')
  })

  it('maps outcomes to state tones', () => {
    expect(outcomeTone('ok')).toBe('ok')
    expect(outcomeTone('auth_failed')).toBe('warn')
    expect(outcomeTone('idle_timeout')).toBe('warn')
    expect(outcomeTone('dns_failed')).toBe('err')
  })

  it('parses port lists', () => {
    expect(parsePortList('8443, 443 443')).toEqual([443, 8443])
    expect(parsePortList('')).toEqual([])
    expect(parsePortList('443, ssh')).toBeNull()
    expect(parsePortList('70000')).toBeNull()
  })
})
