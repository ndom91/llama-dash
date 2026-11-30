import { type RefObject, useEffect } from 'react'

/** Smooth-scrolls `ref` to its bottom whenever `size` changes, e.g. when a feed card is added. */
export function useScrollToBottom(ref: RefObject<HTMLElement | null>, size: number) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: size is the trigger
  useEffect(() => {
    const el = ref.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [ref, size])
}
