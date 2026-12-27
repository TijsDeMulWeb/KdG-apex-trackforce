import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [viteSingleFile()],
  build: { target: 'es2022', assetsInlineLimit: 100000000 },
})
