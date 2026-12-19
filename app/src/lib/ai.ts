/**
 * AI 判题：把用户写的代码发给 DeepSeek，让它判断对错并解释。
 *
 * 设计要点（按需求）：
 * 1. 短对话：每次请求只带 system + 一条「当前代码」消息 + 最近几条追问。
 * 2. 每个题目一个独立会话：切到别的题不会带上上一题的历史。
 * 3. 上下文齐全：题面、示例、方法名、本地跑用例的结果都塞进 system。
 * 4. Key 不进前端：请求打到 /api/deepseek/*，由 vite 代理注入 Authorization。
 */
import { useSyncExternalStore } from 'react'
import { loadUiNumber, saveUiNumber } from './ui'
import type { Problem } from './types'

const AI_MODEL = (import.meta.env.VITE_AGI_MODEL as string | undefined) || 'DeepSeek-V4.1-Flash'

export const AI_FONT_KEY = 'ai.font'
export const AI_FONT_DEFAULT = 14
export const AI_FONT_MIN = 12
export const AI_FONT_MAX = 22
export const AI_FONT_EVENT = 'lc:ai-font'

export type AiFontFamily = 'ui' | 'serif' | 'mono'
export const AI_FONT_FAMILY_KEY = 'lc.ui.ai.fontFamily'
export const AI_FONT_FAMILY_EVENT = 'lc:ai-font-family'

export const AI_FONT_FAMILY_OPTIONS: Array<{
  value: AiFontFamily
  label: string
  css: string
  hint: string
}> = [
  { value: 'ui', label: '黑体', css: 'var(--font-ui)', hint: '无衬线黑体（默认）' },
  { value: 'serif', label: '衬线', css: 'var(--font-display)', hint: '衬线宋体，适合长文阅读' },
  { value: 'mono', label: '等宽', css: 'var(--font-mono)', hint: '等宽字体，代码与文本对齐' },
]

export function clampAiFont(value: number): number {
  if (!Number.isFinite(value)) return AI_FONT_DEFAULT
  return Math.min(AI_FONT_MAX, Math.max(AI_FONT_MIN, Math.round(value)))
}

export function readAiFont(): number {
  return clampAiFont(loadUiNumber(AI_FONT_KEY, AI_FONT_DEFAULT))
}

export function writeAiFont(value: number): number {
  const next = clampAiFont(value)
  saveUiNumber(AI_FONT_KEY, next)
  window.dispatchEvent(new CustomEvent<number>(AI_FONT_EVENT, { detail: next }))
  return next
}

export function readAiFontFamily(): AiFontFamily {
  try {
    const raw = localStorage.getItem(AI_FONT_FAMILY_KEY)
    return raw === 'ui' || raw === 'serif' || raw === 'mono' ? raw : 'ui'
  } catch {
    return 'ui'
  }
}

export function writeAiFontFamily(family: AiFontFamily): AiFontFamily {
  try {
    localStorage.setItem(AI_FONT_FAMILY_KEY, family)
  } catch {
    // 隐私模式或配额满时仍保证当前会话生效
  }
  window.dispatchEvent(new CustomEvent<AiFontFamily>(AI_FONT_FAMILY_EVENT, { detail: family }))
  return family
}

export type Verdict = 'pass' | 'fail' | 'unknown' | null
export type AiProviderKind = 'tongji' | 'official' | 'official-fallback'

export interface AiTurn {
  id: string
  role: 'user' | 'assistant'
  kind: 'qa' | 'review'
  content: string
  /** 仅 kind === 'review' && role === 'user' 时存当时提交的代码消息，供后续追问拼装上下文 */
  codeSnapshot?: string
  /** 仅 kind === 'review' && role === 'assistant' 时存该轮判题结果，供回溯显示 */
  verdict?: Verdict
  score?: number | null
  provider?: AiProviderKind | null
  createdAt: number
}

export interface AiSession {
  problemNo: string
  /** 最近一次送审的代码（用于判断代码是否已修改） */
  codeMessage: string | null
  /** 对话历史（包含自由提问与判题记录） */
  chat: AiTurn[]
  verdict: Verdict
  /** 整体逻辑分 0-10（AI 给的），null = 还没判 / 解析不出来 */
  score: number | null
  /** 最近一次响应实际走的线路 */
  provider: AiProviderKind | null
  /** 思考过程已收到的字数（只用来显示「正在思考…」的进度，不展示内容） */
  reasoningChars: number
  /** 第几次尝试（0 = 首次；重试时 1、2） */
  attempt: number
  /** 重试时的提示文案（显示在等待指示器上） */
  attemptNote: string | null
  busy: boolean
  busyMode: 'review' | 'qa' | null
  streaming: string
  error: string | null
  updatedAt: number
}

const EMPTY: AiSession = {
  problemNo: '',
  codeMessage: null,
  chat: [],
  verdict: null,
  score: null,
  provider: null,
  reasoningChars: 0,
  attempt: 0,
  attemptNote: null,
  busy: false,
  busyMode: null,
  streaming: '',
  error: null,
  updatedAt: 0,
}

const MAX_HISTORY_TURNS = 60
const MAX_API_TURNS = 10

let sessions: Record<string, AiSession> = {}
// useSyncExternalStore 要求快照引用稳定，否则会无限重渲染，所以空会话要缓存
const emptyCache = new Map<string, AiSession>()
const listeners = new Set<() => void>()
const aborts = new Map<string, AbortController>()
const runs = new Map<string, number>()
let runSeq = 0
let turnSeq = 0

function nextTurnId(): string {
  turnSeq += 1
  return `turn-${Date.now()}-${turnSeq}`
}

function emit() {
  listeners.forEach((fn) => fn())
}

function snapshot(no: string): AiSession {
  const existing = sessions[no]
  if (existing) return existing
  let empty = emptyCache.get(no)
  if (!empty) {
    empty = { ...EMPTY, problemNo: no }
    emptyCache.set(no, empty)
  }
  return empty
}

function patch(no: string, next: Partial<AiSession>) {
  sessions = {
    ...sessions,
    [no]: { ...snapshot(no), ...next, problemNo: no, updatedAt: Date.now() },
  }
  emit()
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useAiSession(no: string): AiSession {
  return useSyncExternalStore(
    subscribe,
    () => snapshot(no),
    () => snapshot(no),
  )
}

export function clearSession(no: string) {
  aborts.get(no)?.abort()
  aborts.delete(no)
  runs.set(no, ++runSeq)
  const fresh = { ...EMPTY, problemNo: no, updatedAt: Date.now() }
  emptyCache.set(no, fresh)
  sessions = { ...sessions, [no]: fresh }
  emit()
}

// ---------------------------------------------------------------- 上下文构造

function htmlToText(html: string): string {
  if (!html) return ''
  const el = document.createElement('div')
  el.innerHTML = html
  return (el.textContent || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, max) + '\n…（题面过长，后面省略）'
}

function exampleBlock(problem: Problem): string {
  if (!problem.examples.length) return '（题面未提供示例）'
  return problem.examples
    .slice(0, 3)
    .map((ex, i) => {
      const parts = [`示例 ${i + 1}：`, `输入：${ex.input}`, `输出：${ex.output}`]
      if (ex.explain) parts.push(`解释：${ex.explain}`)
      return parts.join('\n')
    })
    .join('\n\n')
}

export interface RunSummary {
  total: number
  passed: number
  failed: number
  detail: string
}

function buildProblemContextLines(problem: Problem, run: RunSummary | null): string[] {
  const statement = clip(htmlToText(problem.statementHtml), 1800)
  const lines = [
    '## 题目',
    `题号：${problem.no}`,
    `标题：${problem.title}（${problem.level}）`,
    `标签：${problem.tags.join(' / ') || '无'}`,
    `需要实现的方法：Solution.${problem.method}(${problem.params.join(', ') || '...'})`,
    '',
    '## 题面',
    statement || '（题面未收录，请按题目名称和你已知的标准题意判断）',
    '',
    '## 示例',
    exampleBlock(problem),
    '',
  ]
  if (problem.complexity) {
    lines.push(
      '## 本题最优复杂度',
      `时间 ${problem.complexity.time}，空间 ${problem.complexity.space || '—'}。${problem.complexity.loops}`,
      '如果用户的解法明显比这个差（例如最优 O(n) 而他写了 O(n²)），要在【复杂度】里点出来。',
      '',
    )
  }
  if (run) {
    lines.push(
      '## 用户本地跑用例的结果',
      `共 ${run.total} 个用例：通过 ${run.passed}，未通过 ${run.failed}`,
      run.detail,
      '注意：用例通过只代表样例对，不代表解法正确，你必须自己找反例。',
      '注意：标着「[边界]」的用例是构建期按参数类型自动生成的，**可能超出题面约束**（例如给「接雨水」的高度数组塞负数、给 n 塞 0 或 2^31）。',
      '      如果一条失败用例的输入本身违反了题面约束，**不得**把它当作判错依据；只能在【代码解析与问题定位】里作为「如果题目允许这种输入」的提示。',
      '',
    )
  }
  return lines
}

export function buildJudgeSystemPrompt(problem: Problem, run: RunSummary | null): string {
  const lines = [
    '你是一位算法面试教练，负责批改用户手写的 Python 解法。用户是"多年前学过 Python、算法零基础"的人，讲错的时候要说人话、给具体行号。',
    '',
    ...buildProblemContextLines(problem, run),
    '## 判题要求',
    '1. 先在脑子里把代码跑一遍，完成代码解析、用例推演、修改代码与复杂度分析，最后再基于分析结果给出评分和结论，不要在开头提前下结论。',
    '2. 判定必须落在三档之一：✅ 通过 / ❌ 不通过 / ⚠️ 无法确定。',
    '3. 判"通过"只看两件事：逻辑正确、在题面约束内的边界正确（空输入、单元素、重复元素、极值）。',
    '   **复杂度不影响判定**：O(n²) 的正确解仍然是 ✅ 通过，复杂度只在【复杂度】段点评「本题最优是 O(?)」。',
    '4. 判"不通过"必须给出一个**在题面约束内**、能让它出错的具体输入，并写出这段代码实际输出什么、正确答案是什么。',
    '5. 有语法错误就指出哪一行、错在哪。',
    '6. 最终结论必须严格与前面的分析一致；发现题面约束内的错误必须判 ❌ 不通过，拿不准写 ⚠️ 无法确定 —— 判错的代价比多问一句大得多。',
    '7. 不要编造算术：写「实际会发生什么」时，必须逐值算出结果，拿不准就写「需要你本地跑一下」。',
    '',
    '## 输出格式（严格照抄这六段标题，顺序不能变，先解析后评分判定，不要在开头提前给分数或结论）',
    '【代码解析与问题定位】先用人话简述这段代码的思路，再逐行排查语法、逻辑和题面约束内的边界条件；有错误就指出「第 N 行：……」，全部正确就简述为什么对合法输入都成立',
    '【实际会发生什么】拿一个具体且满足题面约束的输入（有错给反例，没错给典型边界）逐值走一遍，写清这段代码实际输出什么、正确答案是什么',
    '【修改后的代码】见下面三条规则（**这一段是重点，用户靠它定位错误**）',
    '【复杂度】时间 O(?) 空间 O(?)（对照本题最优复杂度点评，复杂度不影响通过与否）',
    '【评分】X/10 —— 基于上面的分析给出整体逻辑分。10=可以直接交；7-9=思路对、只有小瑕疵；4-6=方向对但实现有错；1-3=基本不成立；0=跑不起来',
    '【结论】✅ 通过 或 ❌ 不通过 或 ⚠️ 无法确定（后面跟一句话总结理由；必须严格与前面的分析一致）',
    '',
    '## 【修改后的代码】怎么写（三条规则，按情况选一条）',
    'A. 思路基本可行、只是局部有问题或漏了边界 → **在原代码结构和变量名的基础上改**，不要另起炉灶：',
    '   - 保留用户的方法名、参数名、主要变量名、整体流程；',
    '   - 每一处改动/新增，在**那一行末尾**加注释，格式固定为：# ← 改这里：原来是什么 → 现在为什么（新增的行写 # ← 新增：为什么）；',
    '   - 没改的行原样保留，不要顺手重排格式；',
    '   - 输出完整可运行的方法（不要省略号、不要"其余不变"）。',
    'B. 整体思路不成立或代码跑不起来 → 给一份**最小可运行**的正确实现，同样在关键行加 # ← 注释说明思路。',
    'C. 逻辑与边界全部正确 → 这一段只写一个字：无',
    '',
    '示例（只演示注释格式，不要照抄内容）：',
    '```python',
    'class Solution:',
    '    def twoSum(self, nums: List[int], target: int) -> List[int]:',
    '        seen = {}',
    '        for i, x in enumerate(nums):',
    '            if target - x in seen:',
    '                return [seen[target - x], i]',
    '            seen[x] = i  # ← 改这里：原来写在 if 之前 → 会把自己和自己配对（x=3,target=6 时返回 [0,0]）',
    '        return []',
    '```',
  ]
  return lines.join('\n')
}

export function buildQaSystemPrompt(
  problem: Problem,
  code: string,
  run: RunSummary | null,
  hasReviewed: boolean,
): string {
  const lines = [
    '你是一位耐心的算法面试教练。用户是"多年前学过 Python、算法零基础"的人，请用通俗、直接的语言回答问题。',
    '',
    ...buildProblemContextLines(problem, run),
  ]
  if (code.trim()) {
    lines.push(
      '## 用户当前编辑器里的代码',
      '```python',
      code.trim(),
      '```',
      hasReviewed
        ? '注：如果用户改过编辑器里的代码，请以上面展示的最新代码为准。'
        : '注：用户目前只是在向你提问，尚未请求正式判题。',
      '',
    )
  }
  lines.push(
    '## 问答要求',
    '1. 用户正在自由提问或追问，请直接、清晰、说人话地回答当前问题。',
    '2. 如果用户只是在问思路、卡点或为什么这样写，不要未经要求直接剧透完整参考代码；重点讲清原理和关键一步。',
    '3. 不要强行套用判题的六段固定标题，也不要擅自输出【评分】或【结论】（除非用户明确要求对代码打分或判题）。',
    '4. 不要编造算术：如果举例推演，必须逐值核对结果，拿不准就让用户在本地运行一下。',
  )
  return lines.join('\n')
}

export function codeMessageOf(code: string): string {
  return [
    '下面是我写的代码，请批改：',
    '```python',
    code.trim() || '# （还没写代码）',
    '```',
    '请严格按约定的六段格式回答：先解析代码、推演用例、给出修改代码与复杂度，最后再给出【评分】和【结论】。',
  ].join('\n')
}

export function normalizeApiMessages(
  turns: Array<{ role: 'user' | 'assistant'; content: string }>,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = []
  for (const turn of turns) {
    const content = turn.content.trim()
    if (!content) continue
    if (!out.length && turn.role === 'assistant') continue
    const prev = out[out.length - 1]
    if (prev && prev.role === turn.role) {
      if (turn.role === 'user') {
        out[out.length - 1] = { role: 'user', content }
      } else {
        out[out.length - 1] = { role: 'assistant', content: `${prev.content}\n\n${content}` }
      }
      continue
    }
    out.push({ role: turn.role, content })
  }
  return out
}

// ---------------------------------------------------------------- 网络请求

async function describeError(res: Response): Promise<string> {
  let body = ''
  try {
    body = await res.text()
  } catch {
    body = ''
  }
  let apiMessage = ''
  try {
    apiMessage = String(JSON.parse(body)?.error?.message || '')
  } catch {
    apiMessage = ''
  }
  if (apiMessage && (res.status === 401 || res.status === 403 || res.status === 502)) {
    return apiMessage
  }
  if (res.status === 401) return 'API Key 无效或未配置（401）。去「设置 → AI 解析与判题线路」检查。'
  if (res.status === 402) return 'DeepSeek 官网账户余额不足（402）。'
  if (res.status === 429) return '请求太频繁（429），等几秒再试。'
  if (res.status === 404) return '代理没生效（404）。确认服务已启动或重启 dev server。'
  return `请求失败（${res.status}）：${(apiMessage || body).slice(0, 300) || '无响应体'}`
}

function parseProviderHeader(header: string | null): AiProviderKind | null {
  return header === 'tongji' || header === 'official' || header === 'official-fallback' ? header : null
}

/** 流式请求的鲁棒性参数（2026-12 加：判题卡死 / 截断） */
/** 判题要写七段 + 改好的代码，4k 不够；推理模型的思考 token 也占预算，直接给足 */
const MAX_TOKENS_FIRST = 16384
/** 被截断 / 空回复时重试用的上限 */
const MAX_TOKENS_ESCALATED = 32768
/** 超过这么久没收到任何字节就判超时（思考期间平台会持续推 reasoning，不会误杀） */
const STREAM_IDLE_TIMEOUT_MS = 90000
/** 单次请求的总时长上限 */
const STREAM_TOTAL_TIMEOUT_MS = 360000
/** 可重试错误最多再试几次 */
const MAX_RETRIES = 2

class AiStreamError extends Error {
  retryable: boolean
  constructor(message: string, retryable = true) {
    super(message)
    this.name = 'AiStreamError'
    this.retryable = retryable
  }
}

interface StreamOptions {
  maxTokens?: number
  onReasoning?: (chars: number) => void
}

async function streamChat(
  messages: Array<{ role: string; content: string }>,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
  options: StreamOptions = {},
): Promise<{ text: string; provider: AiProviderKind | null }> {
  // 自己再包一层 AbortController：超时要能中断 fetch，同时把「用户点了停止」和「超时」区分开
  const controller = new AbortController()
  let timedOut: string | null = null
  let idleTimer: ReturnType<typeof setTimeout> | null = null
  const onExternalAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onExternalAbort)
  }
  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      timedOut = `AI 超过 ${Math.round(STREAM_IDLE_TIMEOUT_MS / 1000)} 秒没有返回新内容，已中断`
      controller.abort()
    }, STREAM_IDLE_TIMEOUT_MS)
  }
  const totalTimer = setTimeout(() => {
    timedOut = `AI 这次回答超过 ${Math.round(STREAM_TOTAL_TIMEOUT_MS / 60000)} 分钟还没结束，已中断`
    controller.abort()
  }, STREAM_TOTAL_TIMEOUT_MS)
  const cleanup = () => {
    if (idleTimer) clearTimeout(idleTimer)
    clearTimeout(totalTimer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
  armIdle()

  try {
    const res = await fetch('/api/deepseek/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: AI_MODEL,
        messages,
        stream: true,
        temperature: 0.3,
        max_tokens: options.maxTokens ?? MAX_TOKENS_FIRST,
      }),
      signal: controller.signal,
    })
    if (!res.ok || !res.body) {
      const retryable = res.status >= 500 || res.status === 429 || res.status === 408
      throw new AiStreamError(await describeError(res), retryable)
    }
    const provider = parseProviderHeader(res.headers.get('X-AI-Provider'))

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let reasoningChars = 0
    let finishReason: string | null = null
    let streamError: string | null = null

    const handleLine = (raw: string) => {
      const line = raw.trim()
      if (!line.startsWith('data:')) return
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') return
      let json: {
        error?: { message?: string }
        choices?: Array<{
          finish_reason?: string | null
          delta?: { content?: string; reasoning?: string; reasoning_content?: string }
        }>
      }
      try {
        json = JSON.parse(payload)
      } catch {
        return // 不完整的行，等下一块
      }
      if (json.error) {
        streamError = String(json.error.message || '上游返回了错误')
        return
      }
      const choice = json.choices?.[0]
      const delta = choice?.delta ?? {}
      const reasoning = delta.reasoning_content ?? delta.reasoning ?? ''
      if (reasoning) {
        reasoningChars += reasoning.length
        options.onReasoning?.(reasoningChars)
      }
      const piece = delta.content ?? ''
      if (piece) {
        text += piece
        onDelta(piece)
      }
      if (choice?.finish_reason) finishReason = String(choice.finish_reason)
    }

    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      armIdle()
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const raw of lines) handleLine(raw)
      if (streamError) break
    }
    if (buffer.trim()) handleLine(buffer)

    if (streamError) throw new AiStreamError(String(streamError))
    if (!text.trim()) {
      throw new AiStreamError(
        'AI 只回了思考过程、没有正文（多半是输出上限被思考占满了），正在自动重试…',
      )
    }
    if (finishReason === 'length') {
      throw new AiStreamError('AI 的回答被长度上限截断了（输出没写完），正在加大上限重试…')
    }
    return { text, provider }
  } catch (err) {
    if (timedOut) throw new AiStreamError(timedOut)
    if ((err as Error)?.name === 'AbortError') throw err
    if (err instanceof AiStreamError) throw err
    throw new AiStreamError('网络中断：' + ((err as Error)?.message || String(err)))
  } finally {
    cleanup()
  }
}

/**
 * 带重试的流式请求：截断 / 空回复 / 超时 / 网络中断 → 自动再来一次，
 * 第二次起把 max_tokens 提到 MAX_TOKENS_ESCALATED。用户点停止时立即退出。
 */
async function streamWithRetry(
  no: string,
  seq: number,
  messages: Array<{ role: string; content: string }>,
  signal: AbortSignal,
): Promise<{ text: string; provider: AiProviderKind | null }> {
  let lastError: unknown = null
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (runs.get(no) !== seq) throw new DOMException('aborted', 'AbortError')
    if (attempt > 0) {
      patch(no, {
        streaming: '',
        reasoningChars: 0,
        attempt,
        attemptNote: `第 ${attempt + 1} 次尝试（上一次：${(lastError as Error)?.message || '失败'}）`,
      })
      await new Promise((resolve) => setTimeout(resolve, 1200 * attempt))
      if (runs.get(no) !== seq) throw new DOMException('aborted', 'AbortError')
    }
    try {
      return await streamChat(
        messages,
        (delta) => {
          if (runs.get(no) === seq) patch(no, { streaming: snapshot(no).streaming + delta })
        },
        signal,
        {
          maxTokens: attempt === 0 ? MAX_TOKENS_FIRST : MAX_TOKENS_ESCALATED,
          onReasoning: (chars) => {
            if (runs.get(no) === seq) patch(no, { reasoningChars: chars })
          },
        },
      )
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err
      lastError = err
      const retryable = !(err instanceof AiStreamError) || err.retryable
      if (!retryable || attempt === MAX_RETRIES) throw err
    }
  }
  throw lastError
}

export function parseVerdict(text: string, options?: { allowFallback?: boolean }): Verdict {
  const matches = [
    ...text.matchAll(
      /(?:【(?:最终判定|结论|判定)】)(?:[：: \t*]*(?:\r?\n){0,2}[ \t*]*)([^\n]+)/g,
    ),
  ]
  if (matches.length) {
    const last = matches[matches.length - 1][1]
    if (/⚠|无法确定|待定/.test(last)) return 'unknown'
    if (/❌|不通过|未通过|有错误/.test(last)) return 'fail'
    if (/✅|通过/.test(last)) return 'pass'
  }
  if (options?.allowFallback) {
    const tail = text.slice(-400)
    if (/⚠|无法确定/.test(tail)) return 'unknown'
    if (/❌|不通过|有错误/.test(tail)) return 'fail'
    if (tail.includes('✅')) return 'pass'
  }
  return null
}

/** 从【评分】里抽 0-10 的数值；抽不到返回 null */
export function parseScore(text: string): number | null {
  const matches = [
    ...text.matchAll(
      /(?:【(?:最终评分|评分)】)(?:[：: \t*]*(?:\r?\n){0,2}[ \t*]*)[^\n]*?(\d{1,2}(?:\.\d+)?)\s*(?:\/\s*10|分)/g,
    ),
  ]
  if (!matches.length) return null
  const value = Number(matches[matches.length - 1][1])
  if (!Number.isFinite(value)) return null
  return Math.max(0, Math.min(10, value))
}

// ---------------------------------------------------------------- 对外动作

function beginRun(no: string): { seq: number; signal: AbortSignal } {
  aborts.get(no)?.abort()
  const controller = new AbortController()
  aborts.set(no, controller)
  const seq = ++runSeq
  runs.set(no, seq)
  return { seq, signal: controller.signal }
}

function finishStopped(no: string, mode: 'review' | 'qa') {
  const cur = snapshot(no)
  const partial = cur.streaming.trim()
  const chat = partial
    ? [
        ...cur.chat,
        {
          id: nextTurnId(),
          role: 'assistant' as const,
          kind: mode,
          content: `${partial}\n\n（已手动停止）`,
          createdAt: Date.now(),
        },
      ].slice(-MAX_HISTORY_TURNS)
    : cur.chat
  patch(no, { chat, busy: false, busyMode: null, streaming: '' })
}

function handleStreamError(no: string, seq: number, mode: 'review' | 'qa', err: unknown) {
  if (runs.get(no) !== seq) return
  aborts.delete(no)
  if ((err as Error).name === 'AbortError') {
    finishStopped(no, mode)
    return
  }
  const cur = snapshot(no)
  const partial = cur.streaming.trim()
  // 已经收到了一部分就留着，别让用户白等一场
  const chat = partial
    ? [
        ...cur.chat,
        {
          id: nextTurnId(),
          role: 'assistant' as const,
          kind: mode,
          content: `${partial}\n\n---\n\n（输出中断，上面是已经收到的部分。可以点「重新判题」再来一次。）`,
          createdAt: Date.now(),
        },
      ].slice(-MAX_HISTORY_TURNS)
    : cur.chat
  patch(no, {
    busy: false,
    busyMode: null,
    streaming: '',
    reasoningChars: 0,
    attempt: 0,
    attemptNote: null,
    chat,
    error: (err as Error).message,
  })
}

export async function reviewCode(
  problem: Problem,
  code: string,
  run: RunSummary | null,
): Promise<void> {
  const no = problem.no
  const { seq, signal } = beginRun(no)
  const current = snapshot(no)
  const codeMsg = codeMessageOf(code)
  const triggerTurn: AiTurn = {
    id: nextTurnId(),
    role: 'user',
    kind: 'review',
    content: current.codeMessage ? '重新发起 AI 判题' : '发起 AI 判题',
    codeSnapshot: codeMsg,
    createdAt: Date.now(),
  }
  const chat = [...current.chat, triggerTurn].slice(-MAX_HISTORY_TURNS)
  patch(no, {
    codeMessage: codeMsg,
    chat,
    verdict: null,
    score: null,
    busy: true,
    busyMode: 'review',
    streaming: '',
    reasoningChars: 0,
    attempt: 0,
    attemptNote: null,
    error: null,
  })

  try {
    const messages = [
      { role: 'system', content: buildJudgeSystemPrompt(problem, run) },
      { role: 'user', content: codeMsg },
    ]
    const { text, provider } = await streamWithRetry(no, seq, messages, signal)
    if (runs.get(no) !== seq) return
    aborts.delete(no)
    const verdict = parseVerdict(text, { allowFallback: true })
    const score = parseScore(text)
    const replyTurn: AiTurn = {
      id: nextTurnId(),
      role: 'assistant',
      kind: 'review',
      content: text,
      verdict,
      score,
      provider,
      createdAt: Date.now(),
    }
    patch(no, {
      busy: false,
      busyMode: null,
      streaming: '',
      reasoningChars: 0,
      attempt: 0,
      attemptNote: null,
      verdict,
      score,
      provider,
      chat: [...snapshot(no).chat, replyTurn].slice(-MAX_HISTORY_TURNS),
    })
  } catch (err) {
    handleStreamError(no, seq, 'review', err)
  }
}

export async function askQuestion(
  problem: Problem,
  question: string,
  code: string,
  run: RunSummary | null,
): Promise<void> {
  const q = question.trim()
  if (!q) return
  const no = problem.no
  const { seq, signal } = beginRun(no)
  const current = snapshot(no)
  const userTurn: AiTurn = {
    id: nextTurnId(),
    role: 'user',
    kind: 'qa',
    content: q,
    createdAt: Date.now(),
  }
  const chat = [...current.chat, userTurn].slice(-MAX_HISTORY_TURNS)
  patch(no, {
    chat,
    busy: true,
    busyMode: 'qa',
    streaming: '',
    reasoningChars: 0,
    attempt: 0,
    attemptNote: null,
    error: null,
  })

  try {
    const recentTurns = chat.slice(-MAX_API_TURNS).map((t) => ({
      role: t.role,
      content:
        t.kind === 'review' && t.role === 'user'
          ? t.codeSnapshot || current.codeMessage || '请批改我提交的代码。'
          : t.content,
    }))
    const messages = [
      { role: 'system', content: buildQaSystemPrompt(problem, code, run, Boolean(current.codeMessage)) },
      ...normalizeApiMessages(recentTurns),
    ]
    const { text, provider } = await streamWithRetry(no, seq, messages, signal)
    if (runs.get(no) !== seq) return
    aborts.delete(no)
    const replyTurn: AiTurn = {
      id: nextTurnId(),
      role: 'assistant',
      kind: 'qa',
      content: text,
      provider,
      createdAt: Date.now(),
    }
    patch(no, {
      busy: false,
      busyMode: null,
      streaming: '',
      reasoningChars: 0,
      attempt: 0,
      attemptNote: null,
      provider,
      chat: [...snapshot(no).chat, replyTurn].slice(-MAX_HISTORY_TURNS),
    })
  } catch (err) {
    handleStreamError(no, seq, 'qa', err)
  }
}

export const askFollowUp = askQuestion

export function stopStreaming(no?: string) {
  const targets = no ? [no] : [...new Set([...aborts.keys(), ...Object.keys(sessions)])]
  for (const key of targets) {
    const cur = snapshot(key)
    runs.set(key, ++runSeq)
    aborts.get(key)?.abort()
    aborts.delete(key)
    if (cur.busy) finishStopped(key, cur.busyMode ?? 'qa')
  }
}
