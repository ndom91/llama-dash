import { SegmentedControl } from '../../components/SegmentedControl'
import { SPEECH_FORMATS } from '../../lib/use-playground-speech'
import { chipControlClass, PlaygroundComposerChip } from './PlaygroundComposerChip'

export type SpeechMode = 'text' | 'article'

const MODE_OPTIONS = [
  { value: 'text', label: 'Text' },
  { value: 'article', label: 'Article' },
] as const

type Props = {
  mode: SpeechMode
  onModeChange: (mode: SpeechMode) => void
  voices: string[] | null
  voice: string
  onVoiceChange: (voice: string) => void
  format: string
  onFormatChange: (format: string) => void
}

/** Speech composer toolbar: Text/Article toggle, voice and format. */
export function PlaygroundSpeechToolbar({
  mode,
  onModeChange,
  voices,
  voice,
  onVoiceChange,
  format,
  onFormatChange,
}: Props) {
  return (
    <>
      <SegmentedControl
        legend="Speech input mode"
        options={MODE_OPTIONS}
        value={mode}
        onChange={onModeChange}
        variant="theme"
      />
      <span className="h-4 w-px bg-border" aria-hidden="true" />
      <PlaygroundComposerChip label="voice">
        {voices ? (
          <select
            aria-label="Voice"
            className={`select-native field-sizing-content ${chipControlClass}`}
            value={voice}
            onChange={(e) => onVoiceChange(e.target.value)}
          >
            <option value="">default</option>
            {voices.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            aria-label="Voice"
            className={`w-24 ${chipControlClass}`}
            placeholder="default"
            value={voice}
            onChange={(e) => onVoiceChange(e.target.value)}
          />
        )}
      </PlaygroundComposerChip>
      <PlaygroundComposerChip label="format">
        <select
          aria-label="Format"
          className={`select-native field-sizing-content ${chipControlClass}`}
          value={format}
          onChange={(e) => onFormatChange(e.target.value)}
        >
          {SPEECH_FORMATS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </PlaygroundComposerChip>
    </>
  )
}
