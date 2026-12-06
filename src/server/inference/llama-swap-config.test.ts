import { expect, it } from 'vitest'
import { extractSamplingDefaults } from './llama-swap-config'

it('reads sampling flags from a multiline llama-server command', () => {
  expect(
    extractSamplingDefaults(`
      /opt/llama-upstream-vulkan/llama-server
        --temp 0.7
        --top-p=0.95
        --top-k "20"
        --min-p 0.0
        --temperature '1.0'
        --frequency-penalty -0.5
        --n-predict 32768
        --ctx-size 65536
    `),
  ).toEqual({ temperature: 1, topP: 0.95, topK: 20, minP: 0, frequencyPenalty: -0.5, maxTokens: 32768 })
})

it('ignores flag-like text in quoted arguments and invalid or missing values', () => {
  expect(
    extractSamplingDefaults(
      `llama-server --chat-template '{{ "--temp 2 --presence-penalty 1" }}' --top-k 20.5 --top-p --min-p=invalid -n -1`,
    ),
  ).toEqual({ maxTokens: null })
})
