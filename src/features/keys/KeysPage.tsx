import { useSkeletonReveal } from '../../lib/use-skeleton-reveal'
import { ChevronRight, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageHeader } from '../../components/PageHeader'
import { RouteError } from '../../components/RouteError'
import type { ApiKeyCreated } from '../../lib/api'
import { cn } from '../../lib/cn'
import { useApiKeys, useModels } from '../../lib/queries'
import { CreateKeyForm } from './CreateKeyForm'
import { SuccessCheck } from '../../components/SuccessCheck'
import { KeyCreatedBanner } from './KeyCreatedBanner'
import { KeysEmptyState } from './KeysEmptyState'
import { KeysPageSkeleton } from './KeysPageSkeleton'
import { KeysTable } from './KeysTable'
import { isInactiveKey } from './keyUtils'

const CREATE_FORM_EXIT_TIMEOUT_MS = 400

export function KeysPage() {
  const { data: keys, error, isLoading } = useApiKeys({ refreshUsage: true })
  const { data: models } = useModels()
  const reveal = useSkeletonReveal(isLoading)
  const [showCreate, setShowCreate] = useState(false)
  const [renderCreate, setRenderCreate] = useState(false)
  const [createFormKey, setCreateFormKey] = useState(0)
  const [created, setCreated] = useState<ApiKeyCreated | null>(null)

  useEffect(() => {
    if (showCreate || !renderCreate) return
    const timeout = window.setTimeout(() => setRenderCreate(false), CREATE_FORM_EXIT_TIMEOUT_MS)
    return () => window.clearTimeout(timeout)
  }, [renderCreate, showCreate])

  function openCreate() {
    setCreateFormKey((key) => key + 1)
    setRenderCreate(true)
    setShowCreate(true)
  }

  if (error) {
    return <RouteError kicker="dsh · keys" title="Failed to load API keys" message={error.message} />
  }

  const activeKeys = keys?.filter((key) => !isInactiveKey(key)) ?? []
  const inactiveKeys = keys?.filter(isInactiveKey) ?? []
  const modelIds = models?.map((model) => model.id)

  return (
    <div className="content">
      <div className="page min-h-full flex-1 bg-surface-1">
        <PageHeader
          kicker="dsh · keys"
          title="API Keys"
          subtitle="manage proxy authentication and rate limits"
          variant="integrated"
          className={created ? '!border-b-0' : undefined}
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreate}>
              <Plus size={14} strokeWidth={2} />
              Create key
            </button>
          }
        />

        {created ? (
          <div className="border-b border-border py-3">
            <KeyCreatedBanner
              rawKey={created.rawKey}
              message="Key created — copy it now, it won't be shown again"
              icon={<SuccessCheck className="text-ok" />}
              className="mx-6 max-md:mx-3"
              onDismiss={() => setCreated(null)}
            />
          </div>
        ) : null}
        {renderCreate ? (
          <CreateKeyForm
            key={createFormKey}
            open={showCreate}
            onCreated={(result) => {
              setCreated(result)
              setShowCreate(false)
            }}
            onCancel={() => setShowCreate(false)}
            onExited={() => setRenderCreate(false)}
          />
        ) : null}

        <section
          className={cn(
            'panel flex min-h-0 flex-1 flex-col overflow-x-auto !rounded-none !border-x-0 !bg-surface-1',
            showCreate && 'border-t',
            reveal && 't-reveal',
          )}
        >
          {isLoading ? (
            <KeysPageSkeleton />
          ) : !keys || keys.length === 0 ? (
            <KeysEmptyState />
          ) : (
            <>
              {activeKeys.length > 0 ? (
                <KeysTable keys={activeKeys} modelIds={modelIds} />
              ) : (
                <div className="px-6 py-8 text-sm text-fg-dim">No active API keys.</div>
              )}
              {inactiveKeys.length > 0 ? (
                <details className="group border-t border-border">
                  <summary className="panel-head cursor-pointer list-none hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                    <ChevronRight
                      className="size-3 shrink-0 text-fg-muted group-open:rotate-90"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    <span className="panel-title">Revoked / expired keys</span>
                    <span className="panel-sub">{inactiveKeys.length}</span>
                  </summary>
                  <KeysTable keys={inactiveKeys} modelIds={modelIds} />
                </details>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
