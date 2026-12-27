import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'scripts/verifyLap.ts',
    outDir: 'build',
    target: 'es2022',
    rolldownOptions: { output: { entryFileNames: 'verifyLap.mjs' } },
  },
})
