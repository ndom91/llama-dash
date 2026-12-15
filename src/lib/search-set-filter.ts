import { ALL_SET_FILTER, type SetFilter } from './request-filters'

// URL search helpers for multi-select filters stored as `dim` (inclusions) or `dim_not` (exclusions).

/** Accepts arrays plus legacy single-value links like `?model=foo`. */
export function asStringList(v: unknown): string[] | undefined {
  const list = (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && x.length > 0)
  return list.length > 0 ? list : undefined
}

/** Like `asStringList`, but keeps an explicit empty array: that is the "nothing selected" state. */
export function asIncludeList(v: unknown): string[] | undefined {
  if (Array.isArray(v) && v.length === 0) return []
  return asStringList(v)
}

/** Reads one multi-select filter from the URL. An inclusion list wins over an exclusion list. */
export function setFilterFromLists(include: readonly string[] | undefined, exclude: readonly string[] | undefined) {
  if (include) return { mode: 'include', values: include } satisfies SetFilter
  return exclude?.length ? ({ mode: 'exclude', values: exclude } satisfies SetFilter) : ALL_SET_FILTER
}

/** The URL patch for one multi-select filter; "all" clears both params. */
export function setFilterPatch<D extends string>(
  dim: D,
  filter: SetFilter,
): Record<D | `${D}_not`, string[] | undefined> {
  const values = [...filter.values]
  const patch =
    filter.mode === 'include'
      ? { [dim]: values, [`${dim}_not`]: undefined }
      : { [dim]: undefined, [`${dim}_not`]: values.length ? values : undefined }
  return patch as Record<D | `${D}_not`, string[] | undefined>
}
