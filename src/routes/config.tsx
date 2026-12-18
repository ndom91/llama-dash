import { createFileRoute } from '@tanstack/react-router'
import { RouteConfigSkeleton } from '../components/skeleton/RouteConfigSkeleton'
import { ConfigPage } from '../features/config/ConfigPage'

export const Route = createFileRoute('/config')({
  ssr: false,
  validateSearch: (search): { model?: string } => (typeof search.model === 'string' ? { model: search.model } : {}),
  component: ConfigRoute,
  pendingComponent: RouteConfigSkeleton,
})

function ConfigRoute() {
  const { model } = Route.useSearch()
  return <ConfigPage model={model} />
}
