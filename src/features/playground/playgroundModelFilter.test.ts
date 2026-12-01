import { describe, expect, it } from 'vitest'
import type { ApiModel } from '../../lib/schemas/model'
import { playgroundModels } from './playgroundModelFilter'

function model(id: string, input: string[], output: string[], kind: ApiModel['kind'] = 'local'): ApiModel {
  return {
    id,
    name: id,
    kind,
    peerId: null,
    peerHost: null,
    selector: null,
    contextLength: null,
    state: 'stopped',
    running: false,
    ttl: null,
    capabilities: { inputModalities: input, outputModalities: output, flags: [], supportedParameters: [] },
  }
}

const tts = model('tts', ['text'], ['audio'])
const llm = model('llm', ['text'], ['text'])
const peer = model('claude', [], [], 'peer')

const ids = (models: ApiModel[]) => models.map((m) => m.id)

describe('playgroundModels', () => {
  it('keeps only models that support the tab type', () => {
    expect(ids(playgroundModels([tts, llm, peer], 'speech', ''))).toEqual(['tts'])
  })

  it('keeps models without capability metadata for chat', () => {
    expect(ids(playgroundModels([tts, llm, peer], 'text', ''))).toEqual(['llm', 'claude'])
  })

  it('keeps the selected model even when it does not match', () => {
    expect(ids(playgroundModels([tts, llm], 'speech', 'llm'))).toEqual(['tts', 'llm'])
  })

  it('falls back to every model when none match', () => {
    expect(ids(playgroundModels([tts, llm], 'image', ''))).toEqual(['tts', 'llm'])
  })
})
