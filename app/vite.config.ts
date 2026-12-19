import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function aiDualProxyPlugin(env: Record<string, string>): Plugin {
  const candidates = [
    resolve(process.cwd(), '../launcher/server.mjs'),
    resolve(process.cwd(), 'launcher/server.mjs'),
  ]
  const resolved = candidates.find((p) => existsSync(p)) ?? candidates[0]
  const serverModuleUrl = pathToFileURL(resolved).href
  let handlerPromise: Promise<(req: unknown, res: unknown, next: () => void) => void> | null = null
  const getHandler = () => {
    if (!handlerPromise) {
      handlerPromise = import(/* @vite-ignore */ serverModuleUrl).then((mod) =>
        mod.createAiMiddleware(env),
      )
    }
    return handlerPromise
  }
  const attach = (middlewares: { use: (fn: (req: unknown, res: unknown, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      void getHandler().then((fn) => fn(req, res, next), next)
    })
  }
  return {
    name: 'ai-dual-proxy',
    configureServer(server) {
      attach(server.middlewares)
    },
    configurePreviewServer(server) {
      attach(server.middlewares)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react(), aiDualProxyPlugin(env)],
    // 固定 host / port / strictPort：学习进度存在浏览器 localStorage 里，而 localStorage 是
    // 按「协议 + 主机 + 端口」隔离的。以前 localhost:5173 和 127.0.0.1:5173 会看到两套空进度，
    // 5173 被占时 Vite 自动换端口也会「丢进度」。这里钉死成唯一地址，避免再踩。
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      // 编辑器/工具落盘时会先生成 .xxx.tmpdir 临时目录，
      // 让 watcher 忽略它们，免得刷 EBUSY 噪音
      watch: { ignored: ['**/.*.tmpdir/**', '**/*.tmpdir/**'] },
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  }
})
