import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { parse } from 'yaml'
import { config } from '../config'

vi.mock('yaml', { spy: true })

import {
  extractCtxSize,
  extractSamplingDefaults,
  getLlamaSwapConfigContextLengths,
  getLlamaSwapModelConfigSnippet,
  getLlamaSwapModelLogNames,
  getLlamaSwapPeerHosts,
  getLlamaSwapSamplingDefaults,
} from './llama-swap-config'

it('reads context sizes from running Gufo and llama-server commands', () => {
  expect(extractCtxSize('gufo serve llm --context=131072')).toBe(131072)
  expect(extractCtxSize('gufo serve llm -context 65536')).toBe(65536)
  expect(extractCtxSize('llama-server --ctx-size=8192')).toBe(8192)
  expect(extractCtxSize('gufo serve llm --context-shift --context-size 32')).toBeNull()
})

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

it('shares one parse across model hints and detects edits, atomic saves and removal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'llama-config-'))
  const file = join(dir, 'config.yaml')
  const original = config.inferenceConfigFile
  const yaml = (ctx: number) => `models:
  a:
    cmd: llama-server --model /models/a.gguf --ctx-size ${ctx} --temp 0.4
  nemochonk:
    cmd: >-
      /opt/gufo/bin/gufo serve llm
      --context 65536
      --sessions 1
peers:
  p:
    proxy: http://test:8080`
  try {
    config.inferenceConfigFile = file
    writeFileSync(file, yaml(4096))
    vi.mocked(parse).mockClear()
    expect(getLlamaSwapModelLogNames('a')).toContain('a.gguf')
    expect(getLlamaSwapModelConfigSnippet('a')).toContain('4096')
    expect(getLlamaSwapConfigContextLengths().get('a')).toBe(4096)
    expect(getLlamaSwapConfigContextLengths().get('nemochonk')).toBe(65536)
    expect(getLlamaSwapSamplingDefaults().get('a')).toEqual({ temperature: 0.4 })
    expect(getLlamaSwapPeerHosts().get('p')).toBe('test:8080')
    expect(parse).toHaveBeenCalledTimes(1)
    writeFileSync(`${file}.tmp`, yaml(8192))
    renameSync(`${file}.tmp`, file)
    expect(getLlamaSwapConfigContextLengths().get('a')).toBe(8192)
    writeFileSync(file, 'models: [')
    expect(getLlamaSwapModelConfigSnippet('a')).toBeNull()
    writeFileSync(file, yaml(1024))
    expect(getLlamaSwapConfigContextLengths().get('a')).toBe(1024)
    rmSync(file)
    expect(getLlamaSwapModelLogNames('a')).toEqual(['a'])
  } finally {
    config.inferenceConfigFile = original
    rmSync(dir, { recursive: true, force: true })
  }
})
