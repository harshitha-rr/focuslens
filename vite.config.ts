import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// connect-src 'self' makes the browser itself refuse to send data anywhere else.
export const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "media-src 'self' blob:", "worker-src 'self' blob:",
  "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ')

export default defineConfig({
  plugins: [react(), {
    name: 'csp', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' as const }],
  }],
  worker: { format: 'es' },
  server: { port: 5199 }, preview: { port: 5198, headers: { 'Content-Security-Policy': CSP } },
  test: { include: ['tests/**/*.test.ts'] },
})
