import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const assets = 'dist/client/assets'
for (const file of readdirSync(assets)) {
  if (!/\.(js|css|svg)$/.test(file)) continue
  const path = join(assets, file)
  const data = readFileSync(path)
  if (data.length < 1024) continue
  writeFileSync(`${path}.gz`, gzipSync(data, { level: 9 }))
  writeFileSync(`${path}.br`, brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 8 } }))
}
