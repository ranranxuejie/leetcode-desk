import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Flag,
  LayoutGrid,
  Play,
  Send,
} from 'lucide-react'
import { CodeLab } from '../components/CodeLab'
import type { CodeLabHandle } from '../components/CodeLab'
import { ExamReport } from '../components/ExamReport'
import { Splitter } from '../components/Splitter'
import { LevelBadge } from '../components/ui'
import { parseExampleToStdin, toAcmStatementHtml } from '../lib/acm'
import { caseCall } from '../lib/cases'
import { useData, useStatement } from '../lib/data'
import { summarizeExam } from '../lib/exam-core'
import type { ExamBook, ExamProblemRecord } from '../lib/exam-core'
import { useExams } from '../lib/exam-store'
import { StatementHtml } from '../lib/markdown'
import { resolveSignature } from '../lib/starter'
import { useToast } from '../lib/toast'
import type { Problem, TestCase } from '../lib/types'
import { loadUiNumber, saveUiNumber } from '../lib/ui'
import { formatClock, tutorialMarkdowns } from '../lib/utils'
import '../styles/exam.css'

const SPLIT_LEFT_MIN = 360
const SPLIT_RIGHT_MIN = 340

function clampSplitPct(pct: number, width: number): number {
  if (!Number.isFinite(pct) || width < 1) return pct
  const min = Math.min(100, Math.ceil((SPLIT_LEFT_MIN / width) * 1000) / 10)
  const max = Math.max(min, Math.floor(((width - SPLIT_RIGHT_MIN) / width) * 1000) / 10)
  return Math.min(Math.max(pct, min), max)
}

export function ExamRoom() {
  const { id } = useParams()
  const { byNo } = useData()
  const {
    getBook,
    resetBook,
    setCurrentIndex,
    saveProblemCode,
    saveProblemCases,
    recordProblemRun,
    toggleFlag,
    tickTime,
    finishBook,
  } = useExams()
  const { toast } = useToast()

  const book = id ? getBook(id) : undefined

  if (!book) {
    return (
      <div className="detail">
        <div className="empty empty--roomy">
          <div className="empty__mark">?</div>
          <h1>没有找到这份考试本</h1>
          <p>它可能已经被删除或本地存储已清空。</p>
          <Link className="btn empty__cta" to="/exam">
            返回测试中心
          </Link>
        </div>
      </div>
    )
  }

  if (book.finishedAt != null) {
    return (
      <div className="detail">
        <ExamReport
          book={book}
          onReset={() => {
            resetBook(book.id)
            toast('已清空全部作答痕迹，重新开始计时', 'success')
          }}
        />
      </div>
    )
  }

  const index = Math.max(0, Math.min(book.problemNos.length - 1, book.currentIndex))
  const currentNo = book.problemNos[index]
  const problem = currentNo ? byNo.get(currentNo) : undefined

  if (!problem) {
    return (
      <div className="detail">
        <div className="empty empty--roomy">
          <div className="empty__mark">?</div>
          <h1>试题不在当前题库中</h1>
          <p>题号 {currentNo} 无法加载。</p>
          <Link className="btn empty__cta" to="/exam">
            返回测试中心
          </Link>
        </div>
      </div>
    )
  }

  return (
    <ExamProblemLoader
      key={`${book.id}-${problem.no}-${book.startedAt}`}
      book={book}
      problem={problem}
      index={index}
      onSelectIndex={(next) => setCurrentIndex(book.id, next)}
      onSaveCode={(code, isStarter) => saveProblemCode(book.id, problem.no, code, isStarter)}
      onSaveCases={(cases) => saveProblemCases(book.id, problem.no, cases)}
      onRecordRun={(passed) => recordProblemRun(book.id, problem.no, passed)}
      onToggleFlag={() => toggleFlag(book.id, problem.no)}
      onTick={() => tickTime(book.id, problem.no, 1)}
      onFinish={() => finishBook(book.id)}
    />
  )
}

interface LoaderProps {
  book: ExamBook
  problem: Problem
  index: number
  onSelectIndex: (index: number) => void
  onSaveCode: (code: string, isStarter: boolean) => void
  onSaveCases: (cases: TestCase[]) => void
  onRecordRun: (passed: boolean | null) => void
  onToggleFlag: () => void
  onTick: () => void
  onFinish: () => void
}

function ExamProblemLoader(props: LoaderProps) {
  const { problem } = props
  const { detail, loading } = useStatement(problem)

  const full = useMemo<Problem>(() => {
    if (!detail) return problem
    return {
      ...problem,
      statementHtml: detail.html,
      examples: detail.examples,
      method: detail.method || problem.method,
      params: detail.params.length ? detail.params : problem.params,
      starterCode: detail.starterCode,
      inPlace: detail.metaData?.output?.paramindex != null,
      acm: detail.acm,
    }
  }, [problem, detail])

  if (loading) return <ExamSkeleton book={props.book} problem={problem} index={props.index} />
  return (
    <ExamWorkspace
      {...props}
      problem={full}
      sampleTestCase={detail?.sampleTestCase ?? ''}
      record={props.book.records[problem.no]}
    />
  )
}

function ExamSkeleton({
  book,
  problem,
  index,
}: {
  book: ExamBook
  problem: Problem
  index: number
}) {
  return (
    <div className="detail">
      <div className="detail__bar exam-bar">
        <Link to="/exam" className="detail__back">
          <ArrowLeft /> 测试
        </Link>
        <span className="detail__bar-title">{book.name}</span>
        <span className="exam-badge" data-tone="neutral">
          第 {index + 1} / {book.problemNos.length} 题
        </span>
      </div>
      <div className="detail__body">
        <div className="detail__left">
          <div className="detail__head">
            <h1>
              No.{problem.no} {problem.title}
            </h1>
          </div>
          <div className="exam-skeleton-lines">
            {Array.from({ length: 7 }).map((_, i) => (
              <div
                key={i}
                className="sk sk--text"
                style={{ width: `${92 - (i % 3) * 14}%` }}
              />
            ))}
          </div>
        </div>
        <div className="detail__right">
          <div className="sk exam-skeleton-code" />
        </div>
      </div>
    </div>
  )
}

interface WorkspaceProps extends LoaderProps {
  sampleTestCase: string
  record?: ExamProblemRecord
}

function ExamWorkspace({
  book,
  problem,
  index,
  sampleTestCase,
  record,
  onSelectIndex,
  onSaveCode,
  onSaveCases,
  onRecordRun,
  onToggleFlag,
  onTick,
  onFinish,
}: WorkspaceProps) {
  const { byDoc } = useData()
  const { toast } = useToast()
  const navigate = useNavigate()
  const labRef = useRef<CodeLabHandle>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [splitPct, setSplitPct] = useState(() => loadUiNumber('exam.split', 48))
  const [sheetOpen, setSheetOpen] = useState(false)
  const [confirmFinish, setConfirmFinish] = useState(false)

  const tickRef = useRef(onTick)
  useEffect(() => {
    tickRef.current = onTick
  }, [onTick])

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        tickRef.current()
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [])

  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const fit = () => {
      const w = el.getBoundingClientRect().width
      if (w > 0) setSplitPct((prev) => clampSplitPct(prev, w))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const resize = useCallback((clientX: number) => {
    const el = bodyRef.current
    if (!el) return
    if (clientX < 0) {
      const w = el.getBoundingClientRect().width
      const next = w > 0 ? clampSplitPct(48, w) : 48
      setSplitPct(next)
      saveUiNumber('exam.split', next)
      return
    }
    const rect = el.getBoundingClientRect()
    if (rect.width < 10) return
    const pct = clampSplitPct(Math.round(((clientX - rect.left) / rect.width) * 1000) / 10, rect.width)
    setSplitPct(pct)
    saveUiNumber('exam.split', pct)
  }, [])

  const markdowns = useMemo(() => tutorialMarkdowns(problem, byDoc), [problem, byDoc])
  const signature = useMemo(() => resolveSignature(problem, markdowns), [problem, markdowns])

  const summary = summarizeExam(book)
  const total = book.problemNos.length
  const isAcm = book.ioMode === 'acm'
  const acmCases = useMemo(() => problem.acm?.cases ?? [], [problem.acm?.cases])
  const statementHtml = useMemo(
    () => (isAcm ? toAcmStatementHtml(problem.statementHtml, acmCases) : problem.statementHtml),
    [isAcm, problem.statementHtml, acmCases],
  )
  const coreEntryLabel = useMemo(() => {
    const name = signature.method || problem.method || 'solve'
    if (/^[A-Z]/.test(name)) return `${name}(...)`
    const params = signature.params.map((p) => p.name).join(', ')
    return `Solution().${name}(${params})`
  }, [signature.method, signature.params, problem.method])
  const limitSec = book.timeLimitMin != null ? book.timeLimitMin * 60 : null
  const remainingSec = limitSec != null ? Math.max(0, limitSec - book.elapsedSec) : null
  const isTimeUp = remainingSec !== null && remainingSec <= 0
  const isTimeLow = remainingSec !== null && remainingSec > 0 && remainingSec <= 300
  const flagged = record?.flagged === true

  const copyText = async (text: string) => {
    try {
      if (!navigator.clipboard) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      toast('已复制到剪贴板', 'success')
    } catch {
      toast('复制失败，请手动选中文本', 'error')
    }
  }

  return (
    <div className="detail">
      <div className="detail__bar exam-bar">
        <button
          type="button"
          className="detail__back"
          onClick={() => navigate('/exam')}
          title="暂离并返回测试中心（作答进度已自动保存）"
        >
          <ArrowLeft /> 测试
        </button>
        <span className="detail__bar-title">{book.name}</span>
        <span className="exam-badge" data-tone={isAcm ? 'accent' : 'neutral'}>
          {isAcm ? 'ACM 模式' : '核心代码'}
        </span>
        <span className="exam-badge" data-tone="neutral">
          第 {index + 1} / {total} 题
        </span>

        <div className="detail__bar-actions">
          <div
            className="detail__timer exam-timer"
            data-warn={isTimeUp || isTimeLow ? 'true' : undefined}
            title={limitSec != null ? '考试倒计时（仅在前台计时）' : '已用时'}
          >
            <Clock />
            <span>
              {remainingSec != null
                ? `剩余 ${formatClock(remainingSec)}`
                : formatClock(book.elapsedSec)}
            </span>
          </div>

          <button
            type="button"
            className={`btn btn--sm${flagged ? ' exam-flag--on' : ''}`}
            onClick={onToggleFlag}
            aria-pressed={flagged}
            title="标记本题稍后复核"
          >
            <Flag /> {flagged ? '已标记' : '标记'}
          </button>

          <button
            type="button"
            className={`btn btn--sm${sheetOpen ? ' active' : ''}`}
            onClick={() => setSheetOpen((v) => !v)}
            aria-expanded={sheetOpen}
          >
            <LayoutGrid /> 答题卡
          </button>

          <button
            type="button"
            className="icon-btn"
            disabled={index <= 0}
            onClick={() => onSelectIndex(index - 1)}
            aria-label="上一题"
            title="上一题"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={index >= total - 1}
            onClick={() => onSelectIndex(index + 1)}
            aria-label="下一题"
            title="下一题"
          >
            <ChevronRight />
          </button>

          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => setConfirmFinish(true)}
          >
            <Send /> 交卷
          </button>
        </div>
      </div>

      {isTimeUp ? (
        <div className="exam-banner exam-banner--warn" role="status">
          <span>规定时间已到，请准备交卷（仍可补充检查后再提交）。</span>
          <button type="button" className="btn btn--sm btn--primary" onClick={onFinish}>
            立即交卷
          </button>
        </div>
      ) : null}

      {confirmFinish ? (
        <div className="exam-banner" role="region" aria-label="交卷确认">
          <span>
            确认交卷？当前已通过 {summary.passed} / {total} 题，未作答 {summary.unseen} 题
            {summary.flagged ? `，已标记 ${summary.flagged} 题` : ''}。交卷后将生成成绩单并开放解析。
          </span>
          <div className="exam-inline-confirm">
            <button type="button" className="btn btn--sm btn--primary" onClick={onFinish}>
              <Check /> 确认交卷
            </button>
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setConfirmFinish(false)}
            >
              继续作答
            </button>
          </div>
        </div>
      ) : null}

      {sheetOpen ? (
        <div className="exam-sheet" role="region" aria-label="答题卡">
          <div className="exam-sheet__head">
            <span className="exam-sheet__summary">
              已通过 {summary.passed} · 已作答 {summary.attempted} · 未作答 {summary.unseen}
            </span>
            <button type="button" className="btn btn--sm" onClick={() => setSheetOpen(false)}>
              收起
            </button>
          </div>
          <div className="exam-sheet__grid">
            {book.problemNos.map((no, idx) => {
              const rec = book.records[no]
              const status = rec?.status ?? 'unseen'
              const isCurrent = idx === index
              return (
                <button
                  key={no}
                  type="button"
                  className={`exam-sheet__cell${isCurrent ? ' current' : ''}`}
                  data-status={status}
                  data-flagged={rec?.flagged ? 'true' : undefined}
                  onClick={() => {
                    onSelectIndex(idx)
                    setSheetOpen(false)
                  }}
                  title={`第 ${idx + 1} 题 · No.${no}`}
                >
                  <span>{idx + 1}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}

      <div
        className="detail__body"
        ref={bodyRef}
        style={{ '--detail-split': `${splitPct}%` } as CSSProperties}
      >
        <div className="detail__left">
          <div className="detail__head">
            <div className="exam-problem-head">
              <h1 className="detail__title">
                No.{problem.no} {problem.title}
              </h1>
              <LevelBadge level={problem.level} />
            </div>
          </div>

          {isAcm ? (
            <div className="exam-acm-spec">
              <div className="exam-acm-spec__title">ACM 输入输出规范</div>
              <div className="exam-acm-spec__sub">输入格式（sys.stdin）：</div>
              <ul className="exam-acm-spec__list">
                {(problem.acm?.inputSpec ?? ['按下方示例格式逐行从标准输入读取参数']).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="exam-acm-spec__sub">输出格式（stdout）：</div>
              <p>
                {problem.acm?.outputSpec ?? '通过 print(...) 将最终结果输出到标准输出。'}
              </p>
            </div>
          ) : (
            <div className="exam-core-entry">
              判题入口：<code>{coreEntryLabel}</code> · 考场不提供代码模板，请从空白自行编写
            </div>
          )}

          <div className="detail__section">
            {statementHtml ? (
              <>
                <StatementHtml html={statementHtml} />
                {isAcm && acmCases.length ? (
                  <div className="an__examples">
                    <div className="detail__statement-head">
                      <h2>ACM 标准样例</h2>
                      <span className="an__note">
                        {acmCases.length} 组 · 已按 ACM 标准输入输出转换
                      </span>
                    </div>
                    {acmCases.map((item, exIdx) => (
                      <div className="example" key={`acm-${exIdx}`}>
                        <div className="example__head">
                          <span>样例 {exIdx + 1}</span>
                          <div className="an__ex-actions">
                            <button
                              type="button"
                              className="an__ex-btn"
                              disabled={!item.stdin}
                              onClick={() =>
                                item.stdin && labRef.current?.loadCase(item.stdin, item.stdout)
                              }
                            >
                              <Play /> 载入用例
                            </button>
                            <button
                              type="button"
                              className="an__ex-btn"
                              disabled={!item.stdin}
                              onClick={() => item.stdin && void copyText(item.stdin)}
                            >
                              <Copy /> 复制 stdin
                            </button>
                          </div>
                        </div>
                        <div className="example__row">
                          <span className="example__label">输入</span>
                          <pre className="example__value example__pre">{item.stdin}</pre>
                        </div>
                        <div className="example__row">
                          <span className="example__label">输出</span>
                          <pre className="example__value example__pre">
                            {item.stdout || (item.expectEmpty ? '（空行）' : '（未收录）')}
                          </pre>
                        </div>
                        {item.explain ? (
                          <div className="example__row">
                            <span className="example__label">解释</span>
                            <span className="example__value example__explain">{item.explain}</span>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : problem.examples.length ? (
                  <div className="an__examples">
                    <div className="detail__statement-head">
                      <h2>示例</h2>
                      <span className="an__note">
                        {problem.examples.length} 条 · 可单条载入右侧用例台
                      </span>
                    </div>
                    {problem.examples.map((example, exIdx) => {
                      const call = caseCall(problem, example, signature)
                      const stdinText = isAcm
                        ? parseExampleToStdin(
                            example,
                            example.params.length ? example.params : problem.params,
                            exIdx === 0 ? sampleTestCase : '',
                          )
                        : ''
                      const payloadToLoad = isAcm ? stdinText : call
                      return (
                        <div className="example" key={`${example.callArgs}-${exIdx}`}>
                          <div className="example__head">
                            <span>示例 {exIdx + 1}</span>
                            <div className="an__ex-actions">
                              <button
                                type="button"
                                className="an__ex-btn"
                                disabled={!payloadToLoad}
                                onClick={() =>
                                  payloadToLoad && labRef.current?.loadCase(payloadToLoad, example.output)
                                }
                              >
                                <Play /> 载入用例
                              </button>
                              <button
                                type="button"
                                className="an__ex-btn"
                                disabled={!payloadToLoad}
                                onClick={() =>
                                  payloadToLoad && void copyText(payloadToLoad)
                                }
                              >
                                <Copy /> {isAcm ? '复制 stdin' : '复制'}
                              </button>
                            </div>
                          </div>
                          <div className="example__row">
                            <span className="example__label">{isAcm ? 'stdin' : '输入'}</span>
                            <span className="example__value">
                              {isAcm ? stdinText || example.input : example.input || call}
                            </span>
                          </div>
                          <div className="example__row">
                            <span className="example__label">输出</span>
                            <span className="example__value">{example.output || '（未收录）'}</span>
                          </div>
                          {example.explain ? (
                            <div className="example__row">
                              <span className="example__label">解释</span>
                              <span className="example__value example__explain">
                                {example.explain}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="notes-empty">
                <div className="notes-empty__title">这道题暂未收录本地题面</div>
                <p>你可以通过顶栏「下一题」跳过本题，或交卷后更换题库重新组卷。</p>
              </div>
            )}
          </div>
        </div>

        <Splitter
          orientation="vertical"
          onResize={resize}
          label="拖动调整题面与代码台的宽度（双击复位）"
        />

        <div className="detail__right">
          <CodeLab
            ref={labRef}
            problem={problem}
            exam={{
              initialCode: record?.code,
              initialCases: record?.cases,
              ioMode: book.ioMode,
              sampleTestCase,
              onSaveCode,
              onSaveCases,
              onRecordRun,
              hideAi: true,
              hideEdgeCases: true,
              blankStarter: true,
            }}
          />
        </div>
      </div>
    </div>
  )
}
