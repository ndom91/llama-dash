import { runAnalytics } from '../analytics.ts'
import { getPrivacySettings, getUsagePanelSettings } from '../settings.ts'
import { parseUsageDays } from '../usage.ts'
import { json, type Route } from './types.ts'

export const usageRoutes: Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/usage$/,
    handler: async (request) => {
      const days = parseUsageDays(new URL(request.url).searchParams.get('days'))
      return json(
        200,
        await runAnalytics(
          'usage',
          [
            {
              days,
              retentionDays: getPrivacySettings().requestLogRetentionDays,
              panels: getUsagePanelSettings().panels,
            },
          ],
          request.signal,
        ),
      )
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/usage\/summary$/,
    handler: async (request) =>
      json(200, await runAnalytics('usageSummary', [getPrivacySettings().requestLogRetentionDays], request.signal)),
  },
]
