import { useCheckpointDatabase, useCompactDatabase } from '../../lib/queries'
import type { ApiSystemStatus } from '../../lib/schemas/system'
import { MetaRow } from './MetaRow'
import { SystemPanel } from './SystemPanel'
import { formatBytesShort } from './systemMetrics'

function bytes(value: number | null) {
  return value == null ? '—' : value < 1024 ? `${value} B` : formatBytesShort(value)
}

export function SystemDatabasePanel({ database }: { database: ApiSystemStatus['database'] }) {
  const checkpoint = useCheckpointDatabase()
  const compact = useCompactDatabase()
  const pending = checkpoint.isPending || compact.isPending
  const used = database.sizeBytes === null ? null : database.sizeBytes - database.reusableBytes
  const actions = (
    <span className="flex items-center gap-3">
      <button
        type="button"
        className="text-info hover:underline disabled:opacity-50"
        onClick={() => checkpoint.mutate()}
        disabled={pending || database.specialPath}
        title="Flush pending writes and truncate the WAL. This can briefly pause writes."
      >
        {checkpoint.isPending ? 'checkpointing…' : 'checkpoint'}
      </button>
      <button
        type="button"
        className="text-info hover:underline disabled:opacity-50"
        onClick={compact.confirmCompact}
        disabled={pending}
        title="Compaction can pause the dashboard and proxy while it runs"
      >
        {compact.isPending ? 'compacting…' : 'compact'}
      </button>
    </span>
  )
  return (
    <SystemPanel title="Database" aside={actions}>
      <dl className="m-0">
        <MetaRow
          label="file · requests"
          value={
            <span title={database.path}>
              {database.path.split('/').pop()} · {database.requestRows.toLocaleString()}
            </span>
          }
        />
        <MetaRow label="incremental vacuum" value={database.incrementalVacuum ? 'enabled' : 'compact to enable'} />
        <MetaRow label="allocated · used" value={`${bytes(database.sizeBytes)} · ${bytes(used)}`} />
        <MetaRow label="reusable · WAL" value={`${bytes(database.reusableBytes)} · ${bytes(database.walBytes)}`} />
        <MetaRow
          label="payloads · limit"
          value={
            <span className={database.payloadBytes > database.payloadBudgetBytes ? 'text-warn' : undefined}>
              {bytes(database.payloadBytes)} / {bytes(database.payloadBudgetBytes)}
            </span>
          }
        />
        <MetaRow
          label="zstd saved"
          value={
            <span title="Measured savings for retained captures since byte tracking began">
              {bytes(database.compressionSavedBytes)}
            </span>
          }
        />
      </dl>
    </SystemPanel>
  )
}
