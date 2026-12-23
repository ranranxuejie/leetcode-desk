import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import CodeMirror from '@uiw/react-codemirror'
import type { BasicSetupOptions } from '@uiw/react-codemirror'
import { python } from '@codemirror/lang-python'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  Terminal,
  X,
} from 'lucide-react'
import { judgeAcmCase } from '../lib/acm'
import {
  loadHuaweiCode,
  loadHuaweiMarks,
  saveHuaweiCode,
  saveHuaweiMarks,
  useHuaweiData,
} from '../lib/huawei-real'
import type { HuaweiMarkKey, HuaweiMarks } from '../lib/huawei-real'
import { Markdown } from '../lib/markdown'
import { usePythonRunner } from '../lib/runner'
import { useThemeState } from '../lib/theme'
import { labPhrases, labStaticTheme, labTheme } from '../components/CodeLab'
import type { CaseRun } from '../lib/types'
import '../styles/huawei.css'

const DIFF_TONE: Record<string, string> = {
  简单: 'easy',
  中等: 'medium',
  困难: 'hard',
}

const BASIC_SETUP: BasicSetupOptions = {
  foldGutter: false,
  highlightActiveLine: true,
  autocompletion: true,
  bracketMatching: true,
  closeBrackets: true,
  indentOnInput: true,
}

const MARK_ITEMS: { key: HuaweiMarkKey; label: string; hint: string }[] = [
  { key: 'understood', label: '看懂了', hint: '题意和思路看懂了（点一下标记）' },
  { key: 'ran', label: '跑通了', hint: '代码跑通了全部测试（全部通过会自动点亮，也可手动点）' },
  { key: 'solo', label: '自主实现', hint: '不看答案，自己独立写出来了' },
]

/** 单条测试是否通过：期望输出为空时，要求实际输出也为空（例如「没有查询就输出空行」） */
function casePassed(expected: string, run: CaseRun | undefined): boolean {
  if (!run) return false
  if ((run.error ?? '').trim()) return false
  if (!expected.trim()) return (run.stdout ?? '').trim() === ''
  return judgeAcmCase(run.stdout, expected, run.error, '').ok === true
}

export function HuaweiProblem() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data, loading } = useHuaweiData()
  const problem = useMemo(() => data?.problems.find((p) => p.id === id) ?? null, [data, id])
  const exam = useMemo(
    () => data?.exams.find((e) => e.id === problem?.examId) ?? null,
    [data, problem],
  )
  const order = useMemo(() => data?.problems.map((p) => p.id) ?? [], [data])
  const index = order.indexOf(id)
  const prevId = index > 0 ? order[index - 1] : null
  const nextId = index >= 0 && index < order.length - 1 ? order[index + 1] : null

  const { resolved } = useThemeState()
  const editorTheme = useMemo(() => labTheme(resolved === 'dark'), [resolved])
  const extensions = useMemo(
    () => [python(), editorTheme, labPhrases, ...labStaticTheme],
    [editorTheme],
  )

  const runner = usePythonRunner()
  const [code, setCode] = useState('')
  const [results, setResults] = useState<CaseRun[] | null>(null)
  const [running, setRunning] = useState(false)
  const [runError, setRunError] = useState<string | null>(null)
  const [showSolution, setShowSolution] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [marks, setMarks] = useState<HuaweiMarks>({
    understood: false,
    ran: false,
    solo: false,
  })
  const saveTimer = useRef<number | null>(null)

  // 切题：载入这道题上次写的代码（没有就是空白 —— 不提供任何模板）
  useEffect(() => {
    if (!problem) return
    setCode(loadHuaweiCode(problem.id))
    setResults(null)
    setRunError(null)
    setShowSolution(false)
    setCopied(null)
    setMarks(loadHuaweiMarks(problem.id))
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
  }, [problem?.id])

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [])

  const onCodeChange = useCallback(
    (value: string) => {
      setCode(value)
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => {
        if (problem) saveHuaweiCode(problem.id, value)
      }, 400)
    },
    [problem],
  )

  const run = useCallback(async () => {
    if (!problem || running) return
    if (!code.trim()) {
      setRunError('编辑器还是空的：先写代码（从 sys.stdin 读入、print 输出）再运行。')
      return
    }
    setRunning(true)
    setRunError(null)
    setResults(null)
    try {
      const cases = problem.tests.map((t, i) => ({ id: `t${i}`, stdin: t.stdin }))
      const outcome = await runner.runAcmCases(code, cases, `huawei-${problem.id}`)
      const list = outcome.cases ?? []
      setResults(list)
      const allPass = problem.tests.every((t, i) => casePassed(t.stdout, list[i]))
      if (allPass) {
        // 全部测试通过 → 自动点亮「跑通了」（手动取消过也会被重新点亮，这是通过的事实）
        setMarks((prev) => {
          if (prev.ran) return prev
          const next = { ...prev, ran: true }
          saveHuaweiMarks(problem.id, next)
          return next
        })
      }
    } catch (err) {
      setRunError((err as Error)?.message || String(err))
    } finally {
      setRunning(false)
    }
  }, [problem, running, code, runner])

  const resetCode = useCallback(() => {
    if (!problem) return
    setCode('')
    saveHuaweiCode(problem.id, '')
    setResults(null)
    setRunError(null)
  }, [problem])

  const toggleMark = useCallback(
    (key: HuaweiMarkKey) => {
      if (!problem) return
      setMarks((prev) => {
        const next = { ...prev, [key]: !prev[key] }
        saveHuaweiMarks(problem.id, next)
        return next
      })
    },
    [problem],
  )

  const copy = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1500)
    } catch {
      // ignore
    }
  }, [])

  if (loading) {
    return (
      <div className="detail hw-detail">
        <div className="hw-loading">正在载入题目…</div>
      </div>
    )
  }
  if (!problem) {
    return (
      <div className="detail hw-detail">
        <div className="hw-loading">
          没有找到这道华为真题。 <Link to="/huawei">回到华为真题</Link>
        </div>
      </div>
    )
  }

  const passed = results
    ? problem.tests.filter((t, i) => casePassed(t.stdout, results[i])).length
    : 0

  return (
    <div className="detail hw-detail">
      <div className="detail__bar hw-bar">
        <Link to="/huawei" className="detail__back">
          <ArrowLeft /> 华为真题
        </Link>
        <span className="detail__bar-title">
          {problem.no} · {problem.title}
        </span>
        <span className={`hw-diff hw-diff--${DIFF_TONE[problem.difficulty] ?? 'medium'}`}>
          {problem.difficulty}
        </span>
        <span className="exam-badge" data-tone="accent">
          ACM 模式
        </span>
        {problem.score ? <span className="hw-score">{problem.score} 分</span> : null}
        <div className="detail__bar-actions">
          <button
            type="button"
            className="btn btn--sm"
            disabled={!prevId}
            onClick={() => prevId && navigate(`/huawei/${prevId}`)}
            title="上一题"
          >
            <ChevronLeft /> 上一题
          </button>
          <button
            type="button"
            className="btn btn--sm"
            disabled={!nextId}
            onClick={() => nextId && navigate(`/huawei/${nextId}`)}
            title="下一题"
          >
            下一题 <ChevronRight />
          </button>
        </div>
      </div>

      <div className="detail__body hw-body">
        <div className="detail__left hw-statement">
          <div className="hw-statement__crumb">
            {exam?.title}
            {problem.source?.note ? ` · ${problem.source.note}` : ''}
          </div>
          <h1 className="hw-statement__title">{problem.title}</h1>
          <div className="hw-statement__meta">
            {problem.tags.map((tag) => (
              <span key={tag} className="hw-tag">
                {tag}
              </span>
            ))}
          </div>

          <div className="hw-markbar" role="group" aria-label="掌握程度标记">
            <span className="hw-markbar__label">掌握程度</span>
            {MARK_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`hw-markbtn${marks[item.key] ? ' is-on' : ''}`}
                aria-pressed={marks[item.key]}
                onClick={() => toggleMark(item.key)}
                title={item.hint}
              >
                {marks[item.key] ? (
                  <Check size={13} />
                ) : (
                  <span className="hw-markbtn__dot" aria-hidden="true" />
                )}
                {item.label}
              </button>
            ))}
            <span className="hw-markbar__hint">一场考试全部「自主实现」→ 列表里标「全部自主实现」并挪到最后</span>
          </div>

          <div className="hw-md">
            <Markdown markdown={problem.statement} />
          </div>

          <h2 className="hw-h2">输入格式</h2>
          <ul className="hw-spec">
            {problem.inputSpec.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>

          <h2 className="hw-h2">输出格式</h2>
          <p className="hw-spec-line">{problem.outputSpec}</p>

          <h2 className="hw-h2">样例</h2>
          {problem.examplesNote ? <div className="hw-note">{problem.examplesNote}</div> : null}
          {problem.examples.map((ex, i) => (
            <div key={i} className="hw-example">
              <div className="hw-example__head">
                <span>样例 {i + 1}</span>
                <button
                  type="button"
                  className="hw-mini-btn"
                  onClick={() => void copy(ex.stdin, `in-${i}`)}
                >
                  {copied === `in-${i}` ? <Check size={12} /> : <Copy size={12} />} 复制 stdin
                </button>
              </div>
              <div className="hw-example__label">输入（stdin）</div>
              <pre className="hw-pre">{ex.stdin}</pre>
              <div className="hw-example__label">输出（stdout）</div>
              <pre className="hw-pre">{ex.stdout || '（空）'}</pre>
              {ex.explain ? <div className="hw-example__explain">说明：{ex.explain}</div> : null}
            </div>
          ))}

          <div className="hw-reveal">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setShowSolution((v) => !v)}
              aria-expanded={showSolution}
            >
              {showSolution ? <EyeOff size={14} /> : <Eye size={14} />}
              {showSolution ? '收起思路与参考答案' : '看思路与参考答案'}
            </button>
          </div>

          {showSolution ? (
            <div className="hw-solution">
              <h2 className="hw-h2">思路</h2>
              <div className="hw-md">
                <Markdown markdown={problem.idea} />
              </div>
              <h2 className="hw-h2">复杂度</h2>
              <p className="hw-spec-line">{problem.complexity}</p>
              <div className="hw-example__head hw-solution__head">
                <span>参考代码（Python · ACM）</span>
                <button
                  type="button"
                  className="hw-mini-btn"
                  onClick={() => void copy(problem.solution ?? '', 'sol')}
                >
                  {copied === 'sol' ? <Check size={12} /> : <Copy size={12} />} 复制代码
                </button>
              </div>
              <pre className="hw-pre hw-pre--code">{problem.solution}</pre>
            </div>
          ) : null}

          <div className="hw-source">
            来源：{problem.source?.author ?? '华为机考'}
            {problem.source?.note ? ` · ${problem.source.note}` : ''}
            <span className="hw-source__tip">
              （原题截图为机考回忆版，个别措辞可能与原卷略有出入）
            </span>
          </div>
        </div>

        <div className="detail__right hw-workspace">
          <div className="hw-editor">
            <CodeMirror
              value={code}
              height="100%"
              theme="none"
              extensions={extensions}
              basicSetup={BASIC_SETUP}
              placeholder="从空白开始：用 sys.stdin 读入、print 输出，写完点「运行」。"
              onChange={onCodeChange}
            />
          </div>

          <div className="hw-toolbar">
            <button
              type="button"
              className="btn btn--run btn--sm"
              onClick={() => void run()}
              disabled={running}
            >
              <Play size={14} /> {running ? '运行中…' : '运行'}
            </button>
            <button type="button" className="btn btn--sm" onClick={resetCode} disabled={running}>
              <RotateCcw size={14} /> 清空
            </button>
            <span className="hw-toolbar__hint">
              <Terminal size={13} /> 纯 ACM：读 stdin，写 stdout。编辑器不提供任何初始化代码。
            </span>
          </div>

          <div className="hw-results" aria-live="polite">
            {runError ? (
              <div className="hw-run-error" role="alert">
                <X size={14} /> {runError}
              </div>
            ) : null}
            {results ? (
              <>
                <div className="hw-results__head">
                  <span>
                    样例通过 <b>{passed}</b> / {problem.tests.length}
                  </span>
                  {passed === problem.tests.length ? (
                    <span className="hw-allpass">
                      <Check size={13} /> 全部通过
                    </span>
                  ) : null}
                </div>
                {problem.tests.map((t, i) => {
                  const r = results[i]
                  if (!r) return null
                  const ok = casePassed(t.stdout, r)
                  const actual = (r.stdout || '').replace(/\r\n/g, '\n').trimEnd()
                  return (
                    <div key={i} className={`hw-result ${ok ? 'is-ok' : 'is-fail'}`}>
                      <div className="hw-result__head">
                        <span>
                          {ok ? <Check size={13} /> : <X size={13} />} 测试 {i + 1}
                        </span>
                        <span className="hw-result__ms">{r.ms ?? 0} ms</span>
                      </div>
                      <div className="hw-result__grid">
                        <div>
                          <div className="hw-example__label">输入</div>
                          <pre className="hw-pre hw-pre--sm">{t.stdin}</pre>
                        </div>
                        <div>
                          <div className="hw-example__label">期望输出</div>
                          <pre className="hw-pre hw-pre--sm">{t.stdout || '（空）'}</pre>
                        </div>
                        <div>
                          <div className="hw-example__label">实际输出</div>
                          <pre className="hw-pre hw-pre--sm">
                            {r.error ? `运行出错：${r.error}` : actual || '（空）'}
                          </pre>
                        </div>
                      </div>
                      {r.stderr ? (
                        <pre className="hw-pre hw-pre--sm hw-stderr">stderr：{r.stderr}</pre>
                      ) : null}
                    </div>
                  )
                })}
              </>
            ) : !runError ? (
              <div className="hw-results__empty">
                点「运行」会在全部 {problem.tests.length} 条测试上跑你的代码（不只是看样例）。
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
