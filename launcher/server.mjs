#!/usr/bin/env node
/**
 * LeetCode 训练台的本地服务（零依赖）。
 *
 * 为什么不用 `vite preview`：
 * - preview 是开发工具，行为会随 Vite 版本变；
 * - 桌面应用只需要「把 app/dist 端出来 + 转发一个 DeepSeek 代理」，自己写 200 行更可控，
 *   也不用在用户机器上装 node_modules。
 *
 * 端口固定 5173：学习进度存在浏览器 localStorage，而 localStorage 按 origin 隔离，
 * 换端口 = 换 origin = 用户看到「进度没了」。所以这里宁可复用已有服务，也不换端口。
 */
import { createServer, request as httpRequest } from 'node:http'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { request as httpsRequest } from 'node:https'
import { gzipSync } from 'node:zlib'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = resolve(HERE, '..')
const DIST = resolve(ROOT, 'app', 'dist')
const ENV_FILE = resolve(ROOT, 'app', '.env.local')
// 设置里填的 Key 存在用户目录（不是仓库里），换版本/重装都不会丢，也不会被 git 提交
const USER_DATA = resolve(
  process.env.LOCALAPPDATA || resolve(process.env.USERPROFILE || '.', 'AppData', 'Local'),
  'LeetCode训练台',
)
const KEY_FILE = resolve(USER_DATA, 'deepseek.key')
const MODE_FILE = resolve(USER_DATA, 'ai-mode.txt')
const PORT = Number(process.env.PORT || 5173)
const HOST = '127.0.0.1'
const TONGJI_FALLBACK_TIMEOUT_MS = 15000
const TONGJI_COOLDOWN_MS = 20000
let tongjiCooldownUntil = 0

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

function userDataDir(extraEnv = {}) {
  return (extraEnv.USER_DATA_DIR || '').trim() || USER_DATA
}

function readStoredKey(extraEnv = {}) {
  try {
    return readFileSync(resolve(userDataDir(extraEnv), 'deepseek.key'), 'utf8').trim()
  } catch {
    return ''
  }
}

function normalizeMode(raw) {
  return raw === 'auto' || raw === 'tongji' || raw === 'official' ? raw : ''
}

function readStoredMode(extraEnv = {}) {
  try {
    return normalizeMode(readFileSync(resolve(userDataDir(extraEnv), 'ai-mode.txt'), 'utf8').trim())
  } catch {
    return ''
  }
}

function writeStoredMode(mode, extraEnv = {}) {
  const next = normalizeMode(mode) || 'auto'
  const dir = userDataDir(extraEnv)
  mkdirSync(dir, { recursive: true })
  writeFileSync(resolve(dir, 'ai-mode.txt'), next, { encoding: 'utf8', mode: 0o600 })
  tongjiCooldownUntil = 0
  return next
}

function readEnvValue(name, extraEnv = {}) {
  const fromProcess = (process.env[name] || '').trim()
  if (fromProcess) return fromProcess
  const fromExtra = (extraEnv[name] || '').trim()
  if (fromExtra) return fromExtra
  if (extraEnv.IGNORE_ENV_FILE === '1') return ''
  try {
    const raw = readFileSync(ENV_FILE, 'utf8')
    const match = new RegExp('^\\s*' + name + '\\s*=\\s*(.+?)\\s*$', 'm').exec(raw)
    return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : ''
  } catch {
    return ''
  }
}

function parseUrlParts(baseUrl, defaultHost, defaultPrefix) {
  try {
    const parsed = new URL(baseUrl)
    const protocol = parsed.protocol === 'http:' ? 'http:' : 'https:'
    const port = parsed.port ? Number(parsed.port) : protocol === 'http:' ? 80 : 443
    return {
      protocol,
      hostname: parsed.hostname,
      port,
      prefix: parsed.pathname.replace(/\/+$/, ''),
    }
  } catch {
    return { protocol: 'https:', hostname: defaultHost, port: 443, prefix: defaultPrefix }
  }
}

function readAiConfig(extraEnv = {}) {
  const tongjiBase = (readEnvValue('AGI_BASE_URL', extraEnv) || 'https://agi.tongji.edu.cn/v1').replace(/\/+$/, '')
  const tongjiModel = readEnvValue('AGI_MODEL', extraEnv) || 'DeepSeek-V4.1-Flash'
  const tongjiKey = readEnvValue('AGI_API_KEY', extraEnv)
  const officialBase = (readEnvValue('DEEPSEEK_BASE_URL', extraEnv) || 'https://api.deepseek.com').replace(/\/+$/, '')
  const officialModel = readEnvValue('DEEPSEEK_MODEL', extraEnv) || 'deepseek-flash'
  const rawStoredKey = readStoredKey(extraEnv)
  // 兼容旧版：如果 deepseek.key 里存的是同济平台 Key，不当作 DeepSeek 官网 Key 使用
  const storedKey = rawStoredKey && rawStoredKey !== tongjiKey ? rawStoredKey : ''
  const envOfficialKey = readEnvValue('DEEPSEEK_API_KEY', extraEnv)
  const officialKey = storedKey || envOfficialKey
  const mode = readStoredMode(extraEnv) || normalizeMode(readEnvValue('AGI_PROVIDER_MODE', extraEnv)) || 'auto'

  return {
    mode,
    tongji: { kind: 'tongji', baseUrl: tongjiBase, model: tongjiModel, key: tongjiKey, ...parseUrlParts(tongjiBase, 'agi.tongji.edu.cn', '/v1') },
    official: {
      kind: 'official',
      baseUrl: officialBase,
      model: officialModel,
      key: officialKey,
      storedKey,
      envKey: envOfficialKey,
      ...parseUrlParts(officialBase, 'api.deepseek.com', ''),
    },
  }
}

function keyStatus(extraEnv = {}) {
  const { mode, tongji, official } = readAiConfig(extraEnv)
  const officialSource = official.storedKey ? 'settings' : process.env.DEEPSEEK_API_KEY ? 'env' : official.envKey ? 'file' : 'none'
  const officialHint = official.key.length >= 4 ? 'sk-…' + official.key.slice(-4) : ''
  const active = mode === 'official' ? official : tongji
  const activeKey = mode === 'official' ? official.key : mode === 'tongji' ? tongji.key : official.key || tongji.key
  return {
    configured: Boolean(activeKey),
    source: official.storedKey ? 'settings' : process.env.DEEPSEEK_API_KEY || process.env.AGI_API_KEY ? 'env' : activeKey ? 'file' : 'none',
    hint: officialHint || (tongji.key.length >= 4 ? 'sk-…' + tongji.key.slice(-4) : ''),
    mode,
    baseUrl: active.baseUrl,
    hostname: active.hostname,
    prefix: active.prefix,
    model: active.model,
    tongjiConfigured: Boolean(tongji.key),
    tongjiHostname: tongji.hostname,
    tongjiModel: tongji.model,
    officialConfigured: Boolean(official.key),
    officialSource,
    officialHint,
    officialModel: official.model,
  }
}

const KEY_PATTERN = /^sk-[A-Za-z0-9_-]{16,}$/

function writeStoredKey(key, extraEnv = {}) {
  const dir = userDataDir(extraEnv)
  mkdirSync(dir, { recursive: true })
  writeFileSync(resolve(dir, 'deepseek.key'), key.trim(), { encoding: 'utf8', mode: 0o600 })
  tongjiCooldownUntil = 0
}

function clearStoredKey(extraEnv = {}) {
  try {
    const file = resolve(userDataDir(extraEnv), 'deepseek.key')
    if (existsSync(file)) rmSync(file, { force: true })
  } catch {}
  tongjiCooldownUntil = 0
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function buildCandidates(config) {
  const { mode, tongji, official } = config
  if (mode === 'official') {
    return official.key ? [{ ...official, label: 'official' }] : []
  }
  if (mode === 'tongji') {
    return tongji.key ? [{ ...tongji, label: 'tongji' }] : []
  }
  if (tongji.key && official.key) {
    if (Date.now() < tongjiCooldownUntil) {
      return [{ ...official, label: 'official-fallback' }]
    }
    return [
      { ...tongji, label: 'tongji' },
      { ...official, label: 'official-fallback' },
    ]
  }
  if (tongji.key) return [{ ...tongji, label: 'tongji' }]
  if (official.key) return [{ ...official, label: 'official' }]
  return []
}

function prepareBodyForCandidate(rawBody, candidate) {
  if (!rawBody.length) return rawBody
  try {
    const parsed = JSON.parse(rawBody.toString('utf8'))
    const model = String(parsed.model || '')
    if (candidate.kind === 'official') {
      if (!model || !/^deepseek-(chat|reasoner|flash)$/i.test(model)) {
        parsed.model = candidate.model
      }
    } else if (!model || /^deepseek-(chat|reasoner)$/i.test(model)) {
      parsed.model = candidate.model
    }
    return Buffer.from(JSON.stringify(parsed), 'utf8')
  } catch {
    return rawBody
  }
}

function proxyDeepSeek(req, res, extraEnv = {}) {
  const config = readAiConfig(extraEnv)
  const candidates = buildCandidates(config)
  if (!candidates.length) {
    const hint =
      config.mode === 'official'
        ? '还没配置 DeepSeek 官网 API Key：打开「设置 → AI 解析」填入官网 Key（sk-...）。'
        : config.mode === 'tongji'
          ? '还没配置同济大模型平台 Key：请检查 app/.env.local 里的 AGI_API_KEY。'
          : '还没配置模型 Key：打开「设置 → AI 解析」填入 DeepSeek 官网 Key，或在 app/.env.local 配置同济 Key。'
    sendJson(res, 401, { error: { message: hint } })
    return
  }

  const chunks = []
  req.on('data', (chunk) => chunks.push(chunk))
  req.on('error', () => {
    if (!res.headersSent) sendJson(res, 400, { error: { message: '读取请求体失败' } })
  })
  req.on('end', () => {
    const rawBody = Buffer.concat(chunks)
    const subPath = (req.url || '/').replace(/^\/api\/deepseek/, '') || '/'
    let clientAborted = false
    let activeUpstream = null
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true
        activeUpstream?.destroy()
      }
    })

    const attempt = (idx) => {
      if (clientAborted || res.headersSent) return
      const candidate = candidates[idx]
      const hasFallback = idx + 1 < candidates.length
      const sendBody = prepareBodyForCandidate(rawBody, candidate)
      const targetPath = candidate.prefix + subPath
      const headers = {
        'content-type': String(req.headers['content-type'] || 'application/json'),
        authorization: 'Bearer ' + candidate.key,
        'content-length': sendBody.length,
        accept: String(req.headers.accept || 'text/event-stream, application/json'),
        'accept-encoding': 'identity',
      }

      const requester = candidate.protocol === 'http:' ? httpRequest : httpsRequest
      const reqOptions = {
        hostname: candidate.hostname,
        port: candidate.port,
        path: targetPath,
        method: req.method,
        headers,
        timeout: 180000,
      }
      if (candidate.kind === 'tongji') reqOptions.family = 4

      let settled = false
      const headerTimeoutMs = hasFallback ? TONGJI_FALLBACK_TIMEOUT_MS : 180000
      const headerTimer = setTimeout(() => {
        if (!settled) upstream.destroy(new Error('CONNECT_TIMEOUT'))
      }, headerTimeoutMs)

      const upstream = requester(reqOptions, (upstreamRes) => {
        settled = true
        clearTimeout(headerTimer)
        const status = upstreamRes.statusCode || 502
        const shouldFallback =
          hasFallback && (status === 403 || status === 401 || status === 404 || status >= 500)
        if (shouldFallback) {
          upstreamRes.resume()
          if (candidate.kind === 'tongji') tongjiCooldownUntil = Date.now() + TONGJI_COOLDOWN_MS
          attempt(idx + 1)
          return
        }
        if (candidate.kind === 'tongji' && status === 403) {
          const parts = []
          upstreamRes.on('data', (chunk) => parts.push(chunk))
          upstreamRes.on('end', () => {
            let detail = ''
            try {
              detail = JSON.parse(Buffer.concat(parts).toString('utf8'))?.error?.message || ''
            } catch {
              detail = Buffer.concat(parts).toString('utf8').slice(0, 120)
            }
            const extra = config.official.key
              ? ''
              : '（在「设置 → AI 解析」填入 DeepSeek 官网 Key 后，连不上 VPN 时会自动切到官网 API）'
            sendJson(res, 403, {
              error: {
                message:
                  '连不上同济大模型平台（403）：请先连校园网 / 校园 VPN 再试。' +
                  (detail ? ' 平台原话：' + detail : '') +
                  extra,
              },
            })
          })
          return
        }
        if (candidate.kind === 'tongji' && status < 400) tongjiCooldownUntil = 0
        const outHeaders = { ...upstreamRes.headers }
        delete outHeaders.connection
        delete outHeaders['keep-alive']
        delete outHeaders['transfer-encoding']
        outHeaders['cache-control'] = 'no-cache'
        outHeaders['x-accel-buffering'] = 'no'
        outHeaders['x-ai-provider'] = candidate.label
        outHeaders['access-control-expose-headers'] = 'X-AI-Provider'
        res.writeHead(status, outHeaders)
        if (typeof res.flushHeaders === 'function') res.flushHeaders()
        // SSE 心跳：模型思考期间上游可能几十秒才吐下一段，定时发注释行让浏览器/中间层知道连接还活着
        let pingTimer = null
        if (String(outHeaders['content-type'] || '').includes('text/event-stream')) {
          pingTimer = setInterval(() => {
            try {
              if (!res.writableEnded) res.write(': ping\n\n')
            } catch {
              // 连接没了就停
            }
          }, 15000)
        }
        const stopPing = () => {
          if (pingTimer) clearInterval(pingTimer)
          pingTimer = null
        }
        res.on('close', stopPing)
        res.on('finish', stopPing)
        upstreamRes.on('end', stopPing)
        upstreamRes.on('error', (error) => {
          stopPing()
          endAfterHeaders('上游中断：' + error.message)
        })
        upstreamRes.on('aborted', () => {
          stopPing()
          endAfterHeaders('上游连接被中断（可能超时或网络抖动）')
        })
        upstreamRes.pipe(res)
      })
      activeUpstream = upstream
      upstream.on('timeout', () => {
        upstream.destroy(new Error('上游 180 秒没有新数据（响应超时）'))
      })
      // 已经开始流式输出后上游挂了：必须给前端一个明确的结束（否则 reader.read() 永远不返回）
      let streamClosed = false
      const endAfterHeaders = (message) => {
        if (streamClosed || clientAborted) return
        streamClosed = true
        try {
          if (!res.writableEnded) {
            res.write('\n\ndata: ' + JSON.stringify({ error: { message } }) + '\n\n')
            res.write('data: [DONE]\n\n')
            res.end()
          }
        } catch {
          try { res.destroy() } catch { }
        }
      }
      upstream.on('error', (error) => {
        clearTimeout(headerTimer)
        if (clientAborted) return
        if (res.headersSent) {
          endAfterHeaders('上游中断：' + error.message)
          return
        }
        if (hasFallback) {
          settled = true
          if (candidate.kind === 'tongji') tongjiCooldownUntil = Date.now() + TONGJI_COOLDOWN_MS
          attempt(idx + 1)
          return
        }
        const vpnTip =
          candidate.kind === 'tongji'
            ? config.official.key
              ? '。请检查校园 VPN 是否连着。'
              : '。请检查校园 VPN，或在「设置 → AI 解析」配置 DeepSeek 官网 Key 自动备用。'
            : ''
        sendJson(res, 502, {
          error: { message: `上游请求失败（${candidate.hostname}）：${error.message}${vpnTip}` },
        })
      })
      upstream.end(sendBody)
    }
    attempt(0)
  })
}

// 桌面版首屏要拉 problems.json(3.4MB) + tutorials.json(2.9MB)，不压缩的话每个页面 6.3MB。
// 这里对文本类资源做 gzip（结果按「路径+大小+修改时间」缓存，不会每次请求现压）。
const GZIP_TYPES = new Set(['.json', '.js', '.mjs', '.css', '.html', '.svg', '.txt', '.md', '.map'])
const GZIP_MIN_BYTES = 1024
const gzipCache = new Map()

function acceptsGzip(req) {
  const header = String(req.headers['accept-encoding'] || '')
  return /\bgzip\b/i.test(header)
}

function gzipFor(filePath, stats) {
  const key = `${filePath}|${stats.size}|${stats.mtimeMs}`
  const cached = gzipCache.get(key)
  if (cached) return cached
  const buffer = gzipSync(readFileSync(filePath), { level: 6 })
  if (gzipCache.size > 32) gzipCache.clear()
  gzipCache.set(key, buffer)
  return buffer
}

function serveFile(req, res, filePath) {
  const stats = statSync(filePath)
  const ext = extname(filePath).toLowerCase()
  const type = MIME[ext] || 'application/octet-stream'
  // 只有 Vite 带内容哈希的产物（dist/assets/*）才能标「一年不可变」。
  // data/*.json 会随题库重建而变化，必须走协商缓存 —— 否则桌面版会一直吃旧题库，
  // 表现就是「题库明明重建了，打开还是老数据」。
  const immutable = /[\\/]assets[\\/]/.test(filePath)
  // gzip 和原文用不同的 ETag 后缀：协商缓存要按「变体」分别命中，不能混
  const useGzip =
    acceptsGzip(req) && GZIP_TYPES.has(ext) && stats.size >= GZIP_MIN_BYTES
  const etag = `W/"${stats.size}-${Math.round(stats.mtimeMs)}${useGzip ? '-gz' : ''}"`
  const headers = {
    'content-type': type,
    'accept-ranges': 'bytes',
    etag,
    vary: 'Accept-Encoding',
    'last-modified': stats.mtime.toUTCString(),
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  }

  const inm = req.headers['if-none-match']
  if (!immutable && inm && inm === etag) {
    res.writeHead(304, headers)
    res.end()
    return
  }

  if (useGzip) {
    let buffer
    try {
      buffer = gzipFor(filePath, stats)
    } catch {
      // 压缩失败就退回原文，别让整个页面打不开
      res.writeHead(200, { ...headers, 'content-length': stats.size })
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      createReadStream(filePath).pipe(res)
      return
    }
    res.writeHead(200, {
      ...headers,
      'content-encoding': 'gzip',
      'content-length': buffer.length,
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    res.end(buffer)
    return
  }

  res.writeHead(200, { ...headers, 'content-length': stats.size })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(filePath).pipe(res)
}

// ---------------------------------------------------------------------------
// 进度迁移（只在桌面版第一次启动时用一次）
//
// 旧版把进度存在 Chrome 的 localStorage 里，新版用 WebView2（独立 profile）看不到它。
// 启动器会临时开一个 Chrome 窗口打开 /?migrate=1，页面把 localStorage 里关心的键
// POST 到这里，启动器再取走写进 WebView2。数据只在本机内存里过一遍，不落盘。
// ---------------------------------------------------------------------------
let migratePayload = null

function handleMigrate(req, res, pathname) {
  if (pathname === '/__migrate/reset') {
    migratePayload = null
    res.writeHead(204).end()
    return true
  }
  if (pathname !== '/__migrate') return false

  if (req.method === 'POST') {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > 8 * 1024 * 1024) req.destroy() // 进度 JSON 不会超过几 MB
    })
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          migratePayload = parsed
        }
      } catch {
        // 格式不对就当没收到
      }
      res.writeHead(204, { 'access-control-allow-origin': '*' }).end()
    })
    return true
  }

  res.writeHead(200, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  })
  res.end(JSON.stringify(migratePayload || {}))
  return true
}

// ---------------------------------------------------------------------------
// 设置里的 DeepSeek Key（只在本机保存，不经过任何第三方；前端永远拿不到完整 Key）
// ---------------------------------------------------------------------------
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk
      if (body.length > limit) req.destroy()
    })
    req.on('end', () => resolve(body))
    req.on('error', () => resolve(''))
  })
}

function testCandidate(candidate, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      model: candidate.model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false,
    })
    const requester = candidate.protocol === 'http:' ? httpRequest : httpsRequest
    const reqOptions = {
      hostname: candidate.hostname,
      port: candidate.port,
      path: `${candidate.prefix}/chat/completions`,
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        authorization: `Bearer ${candidate.key}`,
      },
      timeout: timeoutMs,
    }
    if (candidate.kind === 'tongji') reqOptions.family = 4
    const request = requester(reqOptions, (upstream) => {
      let text = ''
      upstream.on('data', (chunk) => {
        text += chunk
      })
      upstream.on('end', () => {
        if (upstream.statusCode === 200) {
          resolve({ ok: true, message: '连接正常' })
          return
        }
        if (candidate.kind === 'tongji' && upstream.statusCode === 403) {
          resolve({ ok: false, message: '未连校园网 / 校园 VPN（403）' })
          return
        }
        let message = `HTTP ${upstream.statusCode}`
        try {
          const parsed = JSON.parse(text)
          if (parsed?.error?.message) message = parsed.error.message
        } catch {}
        resolve({ ok: false, message })
      })
    })
    request.on('timeout', () => {
      request.destroy()
      resolve({ ok: false, message: `连接超时（${Math.round(timeoutMs / 1000)} 秒）` })
    })
    request.on('error', (error) => resolve({ ok: false, message: '网络错误：' + error.message }))
    request.write(payload)
    request.end()
  })
}

async function runConnectionTest(config) {
  tongjiCooldownUntil = 0
  if (config.mode === 'official') {
    if (!config.official.key) return { ok: false, message: '还没配置 DeepSeek 官网 API Key' }
    const res = await testCandidate(config.official, 15000)
    return { ok: res.ok, message: res.ok ? 'DeepSeek 官网 API 连接正常' : `官网 API 不可用：${res.message}` }
  }
  if (config.mode === 'tongji') {
    if (!config.tongji.key) return { ok: false, message: '还没配置同济平台 Key' }
    const res = await testCandidate(config.tongji, 6000)
    return { ok: res.ok, message: res.ok ? '同济大模型平台连接正常' : `同济平台不可达：${res.message}` }
  }
  const tRes = config.tongji.key ? await testCandidate(config.tongji, 5000) : { ok: false, message: '未配置' }
  const oRes = config.official.key ? await testCandidate(config.official, 12000) : { ok: false, message: '未配置' }
  if (tRes.ok && oRes.ok) {
    return { ok: true, message: '同济平台可用（优先使用），DeepSeek 官网备用正常' }
  }
  if (tRes.ok) {
    return { ok: true, message: '同济平台可用（尚未配置 DeepSeek 官网备用 Key）' }
  }
  if (oRes.ok) {
    return {
      ok: true,
      message: config.tongji.key
        ? `同济平台当前不可达（${tRes.message}），已就绪 DeepSeek 官网自动接管`
        : 'DeepSeek 官网 API 连接正常',
    }
  }
  return {
    ok: false,
    message: `同济平台：${tRes.message}；官网 API：${oRes.message}`,
  }
}

async function handleKeyApi(req, res, pathname, extraEnv = {}) {
  if (!pathname.startsWith('/api/key')) return false

  if (pathname === '/api/key' && req.method === 'GET') {
    sendJson(res, 200, keyStatus(extraEnv))
    return true
  }

  if (pathname === '/api/key' && req.method === 'POST') {
    const body = await readBody(req)
    let key = ''
    try {
      key = String(JSON.parse(body || '{}').key || '').trim()
    } catch {
      sendJson(res, 400, { error: { message: '请求格式不对' } })
      return true
    }
    if (!KEY_PATTERN.test(key)) {
      sendJson(res, 400, { error: { message: 'Key 格式不对（应该以 sk- 开头，后面是字母数字）' } })
      return true
    }
    const { official } = readAiConfig(extraEnv)
    const tested = await testCandidate({ ...official, key }, 15000)
    if (!tested.ok) {
      sendJson(res, 400, { error: { message: '这个官网 Key 用不了：' + tested.message } })
      return true
    }
    writeStoredKey(key, extraEnv)
    sendJson(res, 200, { ok: true, ...keyStatus(extraEnv) })
    return true
  }

  if (pathname === '/api/key' && req.method === 'DELETE') {
    clearStoredKey(extraEnv)
    sendJson(res, 200, { ok: true, ...keyStatus(extraEnv) })
    return true
  }

  if (pathname === '/api/key/mode' && req.method === 'POST') {
    const body = await readBody(req)
    let mode = ''
    try {
      mode = normalizeMode(String(JSON.parse(body || '{}').mode || '').trim())
    } catch {
      mode = ''
    }
    if (!mode) {
      sendJson(res, 400, { error: { message: '无效的访问模式（只支持 auto / tongji / official）' } })
      return true
    }
    writeStoredMode(mode, extraEnv)
    sendJson(res, 200, { ok: true, ...keyStatus(extraEnv) })
    return true
  }

  if (pathname === '/api/key/test' && req.method === 'POST') {
    const config = readAiConfig(extraEnv)
    if (!config.tongji.key && !config.official.key) {
      sendJson(res, 200, { ok: false, message: '还没有配置任何 API Key' })
      return true
    }
    sendJson(res, 200, await runConnectionTest(config))
    return true
  }

  sendJson(res, 404, { error: { message: 'not found' } })
  return true
}

export function createAiMiddleware(extraEnv = {}) {
  return async (req, res, next) => {
    try {
      const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
      if (pathname.startsWith('/api/deepseek')) {
        proxyDeepSeek(req, res, extraEnv)
        return
      }
      if (await handleKeyApi(req, res, pathname, extraEnv)) return
    } catch (error) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: { message: error instanceof Error ? error.message : String(error) } })
      }
      return
    }
    next?.()
  }
}

const isMain = Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))

const server = isMain ? createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`)
    if (url.pathname.startsWith('/api/deepseek')) {
      proxyDeepSeek(req, res)
      return
    }
    if (handleMigrate(req, res, url.pathname)) return
    if (await handleKeyApi(req, res, url.pathname)) return

    const decoded = decodeURIComponent(url.pathname)
    const candidate = resolve(DIST, `.${decoded}`)
    // 防目录穿越：解析后的路径必须还在 dist 里
    if (!candidate.startsWith(DIST + sep) && candidate !== DIST) {
      res.writeHead(403).end('403')
      return
    }

    if (existsSync(candidate) && statSync(candidate).isFile()) {
      serveFile(req, res, candidate)
      return
    }

    // 带扩展名却没找到 → 真 404，不要回 index.html（否则 Pyodide 加载失败会变成白屏 HTML）
    if (extname(decoded)) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404 Not Found')
      return
    }

    const index = resolve(DIST, 'index.html')
    if (!existsSync(index)) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(
        '没有找到 app/dist，请先在 app 目录执行 npm run build（或运行 launcher\\build.ps1）。',
      )
      return
    }
    serveFile(req, res, index)
  } catch (error) {
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      res.end(`500 ${error.message}`)
    }
  }
}) : null

if (server) {
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      // 端口被占用通常意味着「训练台已经在跑」（或 dev server 在跑），直接复用即可
      console.log(`端口 ${PORT} 已被占用，直接复用现有服务`)
      process.exit(0)
    }
    console.error(`服务启动失败：${error.message}`)
    process.exit(1)
  })

  server.listen(PORT, HOST, () => {
    console.log(`LeetCode 训练台已就绪 http://${HOST}:${PORT}`)
    console.log(`静态目录：${DIST}`)
  })
}
