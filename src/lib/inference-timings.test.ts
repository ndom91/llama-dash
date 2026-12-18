import { expect, it } from 'vitest'
import { inferenceEfficiency } from './inference-timings'

it('omits unsupported ratios and empty denominators', () => {
  expect(
    inferenceEfficiency([{}, { freshPromptTokens: 0, reusedPromptTokens: 0, draftTokens: 0, acceptedDraftTokens: 0 }]),
  ).toBeUndefined()
  expect(
    inferenceEfficiency([
      { freshPromptTokens: 100 },
      { reusedPromptTokens: 10 },
      { draftTokens: 2, acceptedDraftTokens: 3 },
    ]),
  ).toBeUndefined()
})

it('preserves zero cache hits and zero draft acceptances with measured denominators', () => {
  expect(
    inferenceEfficiency([{ freshPromptTokens: 100, reusedPromptTokens: 0, draftTokens: 8, acceptedDraftTokens: 0 }]),
  ).toEqual({
    cache: { fresh: 100, reused: 0 },
    draft: { proposed: 8, accepted: 0 },
  })
})
