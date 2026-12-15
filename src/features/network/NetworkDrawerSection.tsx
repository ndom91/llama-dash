import type { ReactNode } from 'react'
import { SECTION_LABEL } from './networkStyles'

/** One drawer section: 1px divider above, 9.5px mono label, then content. */
export function NetworkDrawerSection({
  label,
  aside,
  children,
}: {
  label: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="border-t border-border px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className={`m-0 font-normal ${SECTION_LABEL}`}>{label}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}
