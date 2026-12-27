import { defineConfig } from 'vite'
import laravel from 'laravel-vite-plugin'

export default defineConfig({
  plugins: [laravel({ input: ['src/main.ts', 'src/account/auth.css'], refresh: true })],
  build: { target: 'es2022' },
  server: { watch: { ignored: ['**/storage/framework/views/**'] } },
})
