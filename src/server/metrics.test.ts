import { afterAll, describe, expect, it, vi } from 'vitest'

vi.mock('./gpu-poller.ts', () => ({
  getGpuSnapshot: () => ({
    available: true,
    cpuUtilizationPercent: 40,
    driver: 'nvidia',
    polledAt: Date.now(),
    gpus: [
      {
        index: 0,
        name: 'RTX Test',
        memoryUsedMiB: 1024,
        memoryTotalMiB: 2048,
        memoryPercent: 50,
        utilizationPercent: 25,
        temperatureC: 61,
        powerW: 110,
        powerMaxW: 250,
        cores: null,
      },
    ],
  }),
}))

vi.mock('./llama-swap/client.ts', () => ({
  llamaSwap: {
    health: vi.fn(async () => 'OK'),
    listRunning: vi.fn(async () => ({ running: [{ model: 'local-a' }, { model: 'local-b' }] })),
  },
}))

vi.mock('./proxy/log.ts', () => ({
  getRequestLogQueueStats: () => ({ queued: 3, dropped: 1, queuedBytes: 2398, droppedPayloads: 2 }),
}))

vi.mock('./db/index.ts', async () => {
  const { createMigratedTestDb } = await import('./db/test-db')
  const { drizzle } = await import('drizzle-orm/better-sqlite3')
  const schema = await import('./db/schema')
  const sqliteDb = createMigratedTestDb()
  return { db: drizzle(sqliteDb, { schema }), sqliteDb, schema }
})

import { sqliteDb } from './db/index'
afterAll(() => {
  sqliteDb.close()
})

import { renderPrometheusMetrics } from './metrics'

describe('renderPrometheusMetrics', () => {
  it('renders core prometheus metrics', async () => {
    const add = sqliteDb.prepare(`insert into requests
      (id, started_at, duration_ms, method, endpoint, model, status_code, streamed, total_tokens, credential_injection_json)
      values (?, ?, 100, 'POST', ?, ?, ?, 1, ?, ?)`)
    const now = Date.now()
    add.run('a', now, '/v1/messages', 'claude-test', 200, 8, '{"count":2}')
    add.run('b', now, '/v1/messages', 'claude-test', 201, 10, '{"error":"missing"}')
    add.run('c', now, '/other-a', null, 400, 1, null)
    add.run('d', now, '/other-b', '', 429, 2, null)
    add.run('e', now, '/other-b', 'unknown', 429, 3, null)
    const body = await renderPrometheusMetrics()
    const samples = body
      .split('\n')
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.slice(0, line.lastIndexOf(' ')))
    expect(new Set(samples).size).toBe(samples.length)
    expect(body).toContain(
      'llama_dash_requests_total{endpoint="other",model="unknown",status_class="4xx",streamed="true"} 3',
    )
    expect(body).toContain('llama_dash_tokens_total{model="unknown",type="total"} 6')

    expect(body).toContain(
      'llama_dash_requests_total{endpoint="/v1/messages",model="claude-test",status_class="2xx",streamed="true"} 2',
    )
    expect(body).toContain('llama_dash_tokens_total{model="claude-test",type="total"} 18')
    for (const stat of ['p50', 'p99', 'max']) {
      expect(body).toContain(`# TYPE llama_dash_event_loop_delay_${stat}_seconds gauge`)
      expect(body).toContain(`llama_dash_event_loop_delay_${stat}_seconds 0`)
    }
    expect(body).toContain('llama_dash_log_queue_bytes 2398')
    expect(body).toContain('llama_dash_log_queue_payloads_dropped_total 2')
    expect(body).toContain('llama_dash_log_queue_depth 3')
    expect(body).toContain('llama_dash_log_queue_dropped_total 1')
    expect(body).toContain('llama_dash_credential_injections_total{result="success"} 2')
    expect(body).toContain('llama_dash_credential_injections_total{result="failure"} 1')
    expect(body).toContain('llama_dash_upstream_reachable 1')
    expect(body).toContain('llama_dash_models_running 2')
    expect(body).toContain('llama_dash_cpu_utilization_percent 40')
    expect(body).toContain('llama_dash_gpu_power_limit_watts{index="0",name="RTX Test",driver="nvidia"} 250')
    expect(body).toContain('llama_dash_gpu_memory_used_bytes{index="0",name="RTX Test",driver="nvidia"} 1073741824')
  })
})
