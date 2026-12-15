import { defineConfig } from 'vite'

export default defineConfig(({ mode }) => ({
  cacheDir: 'node_modules/.pianist/' + mode,
  base: './',
  build: {
    license: { fileName: 'third-party.md' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-core', test: /three\/build\/three\.core\.js/ },
            { name: 'three-renderer', test: /three\/build\/three\.module\.js/ },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.work/**',
        '**/.venv/**',
        '**/exports/**',
      ],
    },
    watch: {
      ignored: [
        '**/.work/**',
        '**/.venv/**',
        '**/exports/**',
        '**/art/**/*.py',
        '**/art/**/__pycache__/**',
      ],
    },
  },
  optimizeDeps: { noDiscovery: true, include: ['lucide', 'three', 'mediabunny'] },
}))
