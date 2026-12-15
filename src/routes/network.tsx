import { createFileRoute } from '@tanstack/react-router'
import { RouteNetworkSkeleton } from '../components/skeleton/RouteNetworkSkeleton'
import { NetworkPage } from '../features/network/NetworkPage'
import { validateNetworkSearch } from '../features/network/networkSearch'

export const Route = createFileRoute('/network')({
  ssr: false,
  component: NetworkPage,
  pendingComponent: RouteNetworkSkeleton,
  validateSearch: validateNetworkSearch,
})
