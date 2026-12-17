import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as v from 'valibot'
import { expect, it, vi } from 'vitest'
import { UpdatePrivacySettingsBodySchema } from '../../lib/schemas/settings'
import * as schema from '../db/schema'
import { createMigratedTestDb } from '../db/test-db'

it('enforces two days of inference retention for existing and new settings', async () => {
  const sqlite = createMigratedTestDb()
  const db = drizzle(sqlite, { schema })
  sqlite
    .prepare('insert into settings (key, value, updated_at) values (?, ?, ?)')
    .run('request_log_retention_days', '1', Date.now())
  vi.doMock('../db/index.ts', () => ({ db, schema }))
  const { getPrivacySettings, setPrivacySettings } = await import('./settings')
  expect(getPrivacySettings().requestLogRetentionDays).toBe(2)
  expect(getPrivacySettings()).toMatchObject({ bodyRetentionDays: 7, fullBodyRetentionDays: 3, previewKiB: 32 })
  setPrivacySettings({ bodyRetentionDays: 3, requestLogRetentionDays: 14 })
  expect(getPrivacySettings()).toMatchObject({
    bodyRetentionDays: 3,
    fullBodyRetentionDays: 3,
    requestLogRetentionDays: 14,
  })
  expect(v.safeParse(UpdatePrivacySettingsBodySchema, { previewKiB: 0 }).success).toBe(false)
  expect(v.safeParse(UpdatePrivacySettingsBodySchema, { fullBodyRetentionDays: 2, previewKiB: 16 }).success).toBe(true)
  expect(getPrivacySettings().payloadBudgetGiB).toBe(30)
  expect(v.safeParse(UpdatePrivacySettingsBodySchema, { payloadBudgetGiB: 0 }).success).toBe(false)
  setPrivacySettings({ payloadBudgetGiB: 24 })
  expect(getPrivacySettings().payloadBudgetGiB).toBe(24)
  expect(getPrivacySettings().maxStoredBodyBytes).toBeNull()
  setPrivacySettings({ maxStoredBodyBytes: 32768 })
  expect(getPrivacySettings().maxStoredBodyBytes).toBe(32768)
  setPrivacySettings({ maxStoredBodyBytes: null })
  expect(getPrivacySettings().maxStoredBodyBytes).toBeNull()
  expect(v.safeParse(UpdatePrivacySettingsBodySchema, { requestLogRetentionDays: 1 }).success).toBe(false)
  expect(v.safeParse(UpdatePrivacySettingsBodySchema, { requestLogRetentionDays: 2 }).success).toBe(true)
  sqlite.close()
  vi.doUnmock('../db/index.ts')
})
