import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { reportHandler } from './server/report'

// Exercise the very same request handler under Vite without exposing .dev.vars to the browser.
function localReports(): Plugin {
  return {
    name: 'local-report-endpoint',
    apply: 'serve',
    configureServer(server) {
      const publicEnv = loadEnv(server.config.mode, process.cwd(), 'VITE_')
      const vars = existsSync('.dev.vars') ? parseEnv(readFileSync('.dev.vars', 'utf8')) : {}
      const settings = {
        SUPABASE_URL: vars.SUPABASE_URL || publicEnv.VITE_SUPABASE_URL,
        SUPABASE_PUBLISHABLE_KEY:
          vars.SUPABASE_PUBLISHABLE_KEY || publicEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
        LLM_API_KEY: vars.LLM_API_KEY,
        LLM_MODEL: vars.LLM_MODEL,
        LLM_BASE_URL: vars.LLM_BASE_URL,
      }
      server.middlewares.use('/api/report', async (req, res) => {
        if (req.method !== 'POST') {
          res.writeHead(405).end()
          return
        }
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 256) {
            res.writeHead(413).end()
            return
          }
        }
        const result = await reportHandler(
          new Request('http://localhost/api/report', {
            method: 'POST',
            body,
            headers: {
              authorization: req.headers.authorization ?? '',
              'content-type': req.headers['content-type'] ?? '',
            },
          }),
          settings,
        )
        res.writeHead(result.status, Object.fromEntries(result.headers))
        res.end(await result.text())
      })
    },
  }
}
export default defineConfig({
  plugins: [react(), tailwindcss(), localReports()],
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '**/.dev.vars*', '**/.private/**', '**/.git/**', '**/*.{crt,pem}'] },
  },
  build: { chunkSizeWarningLimit: 550 },
})
