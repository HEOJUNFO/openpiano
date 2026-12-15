import { chmodSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

const pkgDir = import.meta.dirname
const rootDir = resolve(pkgDir, '../..')

await build({
  configFile: false,
  root: pkgDir,
  logLevel: 'warn',
  build: {
    outDir: resolve(pkgDir, 'dist'),
    emptyOutDir: true,
    ssr: resolve(pkgDir, 'src/cli.ts'),
    target: 'node22',
    minify: false,
    rolldownOptions: {
      external: [/^node:/, 'ws', '@modelcontextprotocol/sdk', /^@modelcontextprotocol\/sdk\//],
      output: {
        entryFileNames: 'cli.js',
        format: 'es',
      },
    },
  },
  ssr: {
    noExternal: [/^@openpiano\//],
  },
})

const outFile = resolve(pkgDir, 'dist/cli.js')
const body = readFileSync(outFile, 'utf8')
if (!body.startsWith('#!/usr/bin/env node')) {
  writeFileSync(outFile, '#!/usr/bin/env node\n' + body, 'utf8')
}
chmodSync(outFile, 0o755)
copyFileSync(resolve(rootDir, 'LICENSE'), resolve(pkgDir, 'LICENSE'))
