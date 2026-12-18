// Walk one level of an already parsed JSON object or array. Keep original
// whitespace and escapes inside each value so callers can measure wire bytes.
// Array items have no key and appear in order.
export function* jsonChildren(source: string): Generator<[string, string]> {
  const text = source.trim()
  let key = ''
  let start = 1
  let depth = 0
  for (let i = 1; i < text.length; i++) {
    const char = text[i]
    if (char === '"') {
      i++
      while (i < text.length && text[i] !== '"') {
        if (text[i] === '\\') i++
        i++
      }
    } else if (char === ':' && depth === 0) {
      key = JSON.parse(text.slice(start, i))
      start = i + 1
    } else if (depth === 0 && (char === ',' || i === text.length - 1)) {
      const value = text.slice(start, i).trim()
      if (value) yield [key, value]
      start = i + 1
    } else if (char === '[' || char === '{') depth++
    else if (char === ']' || char === '}') depth--
  }
}
