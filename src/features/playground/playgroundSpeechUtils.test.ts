import { expect, it } from 'vitest'
import {
  buildSpeechFilename,
  FALLBACK_CHARS_PER_SEC,
  formatAudioEstimate,
  measureSpeechRates,
} from './playgroundSpeechUtils'

it('uses the generated audio type for download filenames', () => {
  expect(buildSpeechFilename('Hello', 0, 'data:audio/wav;base64,AA==')).toMatch(/\.wav$/)
  expect(buildSpeechFilename('Hello', 0, 'data:audio/mpeg;base64,AA==')).toMatch(/\.mp3$/)
})

it('measures speech rates per model and falls back without data', () => {
  const entries = [
    { input: 'x'.repeat(150), model: 'a', renderMs: 5000, audioDurationSec: 10 },
    { input: 'y'.repeat(999), model: 'b', renderMs: 1000, audioDurationSec: 1 },
  ]
  expect(measureSpeechRates(entries, 'a')).toEqual({ charsPerSec: 15, realtimeFactor: 2 })
  expect(measureSpeechRates(entries, 'c')).toEqual({ charsPerSec: FALLBACK_CHARS_PER_SEC, realtimeFactor: 1 })
})

it('formats audio estimates', () => {
  expect(formatAudioEstimate(8.2)).toBe('~8s')
  expect(formatAudioEstimate(780)).toBe('~13m')
})
