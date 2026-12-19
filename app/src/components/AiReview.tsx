import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ClipboardCheck, Eraser, Loader2, Send, Square, User } from 'lucide-react'
import { Markdown } from '../lib/markdown'
import {
  AI_FONT_DEFAULT,
  AI_FONT_EVENT,
  AI_FONT_FAMILY_EVENT,
  AI_FONT_FAMILY_OPTIONS,
  AI_FONT_MAX,
  AI_FONT_MIN,
  askQuestion,
  clearSession,
  codeMessageOf,
  readAiFont,
  readAiFontFamily,
  reviewCode,
  stopStreaming,
  useAiSession,
  writeAiFont,
  writeAiFontFamily,
  type AiFontFamily,
  type AiTurn,
  type RunSummary,
} from '../lib/ai'
import type { Problem } from '../lib/types'

const VERDICT_TEXT: Record<string, string> = {
  pass: '判定通过',
  fail: '不通过',
  unknown: '无法确定',
}

const PROVIDER_TEXT: Record<string, { label: string; title: string }> = {
  tongji: { label: '同济校内', title: '本次通过同济大模型平台访问' },
  official: { label: '官网 API', title: '本次直连 DeepSeek 官网 API' },
  'official-fallback': { label: '官网自动接管', title: '同济校内平台不可达，已自动切换至 DeepSeek 官网 API' },
}

export function AiReview({
  problem,
  code,
  run,
}: {
  problem: Problem
  code: string
  run: RunSummary | null
}) {
  const session = useAiSession(problem.no)
  const [input, setInput] = useState('')
  const [aiFont, setAiFont] = useState(readAiFont)
  const [aiFontFamily, setAiFontFamily] = useState<AiFontFamily>(readAiFontFamily)
  const bodyRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  // 等待计时：AI 判题可能要想几十秒，显示「已等待 Ns」让用户知道没死
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!session.busy) {
      setElapsed(0)
      return
    }
    const started = Date.now()
    setElapsed(0)
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [session.busy])

  const hasReview = Boolean(session.codeMessage)
  const hasSession = Boolean(session.codeMessage || session.chat.length || session.error)
  const busy = session.busy
  // 代码改过但还没重新判
  const stale = hasReview && session.codeMessage !== codeMessageOf(code)
  const currentFontOption =
    AI_FONT_FAMILY_OPTIONS.find((opt) => opt.value === aiFontFamily) ?? AI_FONT_FAMILY_OPTIONS[0]

  useEffect(() => {
    const onFont = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      setAiFont(typeof detail === 'number' ? detail : readAiFont())
    }
    const onFamily = (event: Event) => {
      const detail = (event as CustomEvent<AiFontFamily>).detail
      setAiFontFamily(detail ?? readAiFontFamily())
    }
    window.addEventListener(AI_FONT_EVENT, onFont)
    window.addEventListener(AI_FONT_FAMILY_EVENT, onFamily)
    return () => {
      window.removeEventListener(AI_FONT_EVENT, onFont)
      window.removeEventListener(AI_FONT_FAMILY_EVENT, onFamily)
    }
  }, [])

  useEffect(() => {
    if (bodyRef.current && stickToBottomRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [session.streaming, session.chat.length, busy])

  const onBodyScroll = () => {
    const el = bodyRef.current
    if (!el) return
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
  }

  const cycleFontFamily = () => {
    const idx = AI_FONT_FAMILY_OPTIONS.findIndex((opt) => opt.value === aiFontFamily)
    const next = AI_FONT_FAMILY_OPTIONS[(idx + 1) % AI_FONT_FAMILY_OPTIONS.length]
    setAiFontFamily(writeAiFontFamily(next.value))
  }

  const start = () => {
    stickToBottomRef.current = true
    void reviewCode(problem, code, run)
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const text = input.trim()
    if (!text || busy) return
    stickToBottomRef.current = true
    setInput('')
    void askQuestion(problem, text, code, run)
  }

  const turns: Array<{ turn: AiTurn; questionNo: number }> = []
  let qCount = 0
  for (const turn of session.chat) {
    const questionNo = turn.role === 'user' && turn.kind === 'qa' ? ++qCount : 0
    turns.push({ turn, questionNo })
  }

  return (
    <div
      className="ai"
      style={
        {
          '--ai-fs': `${aiFont}px`,
          '--ai-font': currentFontOption.css,
        } as CSSProperties
      }
    >
      <div className="ai__bar">
        <span className={`ai__verdict ai__verdict--${session.verdict ?? 'none'}`}>
          {busy
            ? session.busyMode === 'qa'
              ? 'AI 正在回复…'
              : 'AI 正在解析代码…'
            : session.verdict
              ? VERDICT_TEXT[session.verdict]
              : '还没判过'}
        </span>
        {session.score != null && !busy ? (
          <span
            className={`ai__score ai__score--${session.score >= 8 ? 'high' : session.score >= 4 ? 'mid' : 'low'}`}
            title="整体逻辑分（AI 给的 0-10 分）"
          >
            {session.score}/10
          </span>
        ) : null}
        {stale && !busy ? (
          <span className="ai__stale" title="代码改过了，判定结果是旧的">
            代码已修改
          </span>
        ) : null}
        {session.provider && !busy ? (
          <span
            className={`ai__provider ai__provider--${session.provider}`}
            title={PROVIDER_TEXT[session.provider]?.title}
          >
            {PROVIDER_TEXT[session.provider]?.label}
          </span>
        ) : null}
        <div className="ai__actions">
          <div className="ai__font-ctrl" role="group" aria-label="解析字号调节">
            <button
              type="button"
              className="ai__font-btn"
              disabled={aiFont <= AI_FONT_MIN}
              onClick={() => setAiFont(writeAiFont(aiFont - 1))}
              aria-label="缩小解析字号"
              title="缩小解析字号"
            >
              A-
            </button>
            <button
              type="button"
              className="ai__font-val"
              onClick={() => setAiFont(writeAiFont(AI_FONT_DEFAULT))}
              title={`解析字号 ${aiFont}px，点击恢复默认 ${AI_FONT_DEFAULT}px`}
              aria-label="恢复默认解析字号"
            >
              {aiFont}px
            </button>
            <button
              type="button"
              className="ai__font-btn"
              disabled={aiFont >= AI_FONT_MAX}
              onClick={() => setAiFont(writeAiFont(aiFont + 1))}
              aria-label="放大解析字号"
              title="放大解析字号"
            >
              A+
            </button>
          </div>
          <button
            type="button"
            className="btn ai__font-family"
            onClick={cycleFontFamily}
            title={`解析字体：${currentFontOption.hint}（点击切换）`}
          >
            {currentFontOption.label}
          </button>
          {busy ? (
            <button type="button" className="btn" onClick={() => stopStreaming(problem.no)} title="停止生成">
              <Square /> 停止
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={start}
              title="把当前代码发给 AI 先解析后判题"
            >
              {hasReview ? '重新判题' : 'AI 判题'}
            </button>
          )}
          {hasSession ? (
            <button
              type="button"
              className="btn"
              onClick={() => clearSession(problem.no)}
              title="清空这个题目的对话"
              disabled={busy}
            >
              <Eraser />
            </button>
          ) : null}
        </div>
      </div>

      <div className="ai__body" ref={bodyRef} onScroll={onBodyScroll}>
        {session.error ? (
          <div className="ai__error">
            {session.error}
            <div className="ai__error-hint">
              提示：可在顶部「设置 → AI 解析与判题线路」切换线路或填入 DeepSeek 官网 Key 自动备用。
            </div>
          </div>
        ) : null}

        {!session.chat.length && !busy && !session.error ? (
          <div className="ai__empty">
            <div className="ai__empty-title">向 AI 提问或批改这段代码</div>
            <p>
              可以直接在下方输入你的问题（<b>不用先判题</b>）；也可以点击开始判题，让 AI{' '}
              <b>先逐行解析代码与反例，再给出评分和最终通过与否</b>。
            </p>
            <p className="ai__empty-note">
              每道题一个独立会话，换题不会带上上一题的历史；右上角可随时调整解析字体与字号。
            </p>
            <button type="button" className="btn btn--run" onClick={start}>
              开始判题
            </button>
          </div>
        ) : null}

        {turns.length || busy ? (
          <div className="ai__thread">
            {turns.map(({ turn, questionNo }) => {
              if (turn.role === 'user' && turn.kind === 'qa') {
                return (
                  <div key={turn.id} className="ai__turn ai__turn--user">
                    <div className="ai__turn-head">
                      <User />
                      <span>我的提问</span>
                      <span className="ai__turn-no">第 {questionNo} 问</span>
                    </div>
                    <div className="ai__question">{turn.content}</div>
                  </div>
                )
              }
              if (turn.role === 'user' && turn.kind === 'review') {
                return (
                  <div key={turn.id} className="ai__turn ai__turn--trigger">
                    <ClipboardCheck />
                    <span>{turn.content}</span>
                  </div>
                )
              }
              return (
                <div key={turn.id} className="ai__turn ai__turn--assistant">
                  <div className="ai__turn-role">
                    {turn.kind === 'review' ? 'AI 判题解析' : 'AI 回答'}
                  </div>
                  <div className="ai__md ai__md--final">
                    <Markdown markdown={turn.content} />
                  </div>
                  {turn.kind === 'review' && (turn.verdict || turn.score != null) ? (
                    <div className="ai__turn-summary">
                      <span className="ai__turn-summary-label">最终判题结果</span>
                      {turn.verdict ? (
                        <span className={`ai__verdict ai__verdict--${turn.verdict}`}>
                          {VERDICT_TEXT[turn.verdict]}
                        </span>
                      ) : null}
                      {turn.score != null ? (
                        <span
                          className={`ai__score ai__score--${turn.score >= 8 ? 'high' : turn.score >= 4 ? 'mid' : 'low'}`}
                        >
                          {turn.score}/10
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              )
            })}

            {busy && !session.streaming ? (
              <div className="ai__thinking">
                <Loader2 className="spin" />{' '}
                {session.attemptNote
                  ? session.attemptNote
                  : session.busyMode === 'qa'
                    ? '正在思考你的问题…'
                    : session.reasoningChars > 0
                      ? `正在思考…（已思考 ${session.reasoningChars.toLocaleString('zh-CN')} 字）`
                      : '正在先解析代码并推演用例…'}
                {elapsed > 0 ? <span className="ai__elapsed"> 已等待 {elapsed}s</span> : null}
              </div>
            ) : null}

            {busy && session.streaming ? (
              <div className="ai__turn ai__turn--assistant ai__turn--streaming">
                <div className="ai__turn-role">
                  {session.busyMode === 'qa' ? 'AI 回答（生成中…）' : 'AI 判题解析（生成中…）'}
                  {session.reasoningChars > 0 ? ` 已思考 ${session.reasoningChars.toLocaleString('zh-CN')} 字` : ''}
                  {elapsed > 0 ? ` · ${elapsed}s` : ''}
                </div>
                <div className="ai__md">
                  <Markdown markdown={session.streaming} />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <form className="ai__ask" onSubmit={submit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            hasReview
              ? '继续追问：为什么这里要这样改？/ 换个写法行不行？'
              : '直接提问：这道题怎么入手？/ 帮我看看这段思路对不对？'
          }
          disabled={busy}
          spellCheck={false}
        />
        <button type="submit" className="btn" disabled={busy || !input.trim()} aria-label="发送问题">
          <Send />
        </button>
      </form>
    </div>
  )
}
