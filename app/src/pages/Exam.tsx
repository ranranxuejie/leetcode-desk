import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Check,
  Clock,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { useData } from '../lib/data'
import {
  EXAM_POOLS,
  EXAM_PRESETS,
  createExamBook,
  filterPoolProblems,
  pickExamProblems,
  summarizeExam,
} from '../lib/exam-core'
import type {
  ExamIoMode,
  ExamOrder,
  ExamPoolId,
  ExamPreset,
  ExamPresetId,
  ExamScope,
} from '../lib/exam-core'
import { useExams } from '../lib/exam-store'
import { useProgress } from '../lib/progress'
import { useToast } from '../lib/toast'
import type { Level } from '../lib/types'
import { LEVEL_LABEL, formatClock } from '../lib/utils'
import '../styles/exam.css'

const TIME_LIMIT_OPTIONS: Array<{ label: string; value: number | null }> = [
  { label: '不限时', value: null },
  { label: '30 分钟', value: 30 },
  { label: '45 分钟', value: 45 },
  { label: '60 分钟', value: 60 },
  { label: '90 分钟', value: 90 },
  { label: '120 分钟', value: 120 },
  { label: '150 分钟', value: 150 },
]

export function Exam() {
  const { problems } = useData()
  const { data: progressData } = useProgress()
  const { books, createBook, deleteBook, resetBook } = useExams()
  const { toast } = useToast()
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [mode, setMode] = useState<ExamPresetId>('huawei-od')
  const [ioMode, setIoMode] = useState<ExamIoMode>('acm')
  const [pool, setPool] = useState<ExamPoolId>('huawei')
  const [scope, setScope] = useState<ExamScope>('random')
  const [order, setOrder] = useState<ExamOrder>('sequential')
  const [levels, setLevels] = useState<Level[]>(['Easy', 'Medium', 'Hard'])
  const [count, setCount] = useState(3)
  const [timeLimitMin, setTimeLimitMin] = useState<number | null>(150)

  const [confirmResetId, setConfirmResetId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const wrongNos = useMemo(() => {
    const set = new Set<string>()
    for (const [no, st] of Object.entries(progressData.problems)) {
      if (st?.wrong) set.add(no)
    }
    return set
  }, [progressData.problems])

  const candidates = useMemo(
    () => filterPoolProblems(problems, pool, levels, wrongNos),
    [problems, pool, levels, wrongNos],
  )

  const applyPreset = (preset: ExamPreset) => {
    setMode(preset.id)
    setIoMode(preset.ioMode)
    setPool(preset.pool)
    setScope(preset.scope)
    setOrder(preset.order)
    setLevels(preset.levels.slice())
    setCount(preset.count)
    setTimeLimitMin(preset.timeLimitMin)
    toast(`已载入「${preset.title}」配置`)
  }

  const launchPreset = (preset: ExamPreset) => {
    const picked = pickExamProblems(problems, {
      pool: preset.pool,
      scope: preset.scope,
      order: preset.order,
      levels: preset.levels,
      count: preset.count,
      quota: preset.quota,
      wrongNos,
    })
    if (!picked.length) {
      toast('当前题库条件下没有可用的公开题面', 'error')
      return
    }
    const book = createExamBook(
      {
        mode: preset.id,
        ioMode: preset.ioMode,
        pool: preset.pool,
        scope: preset.scope,
        order: preset.order,
        levels: preset.levels,
        timeLimitMin: preset.timeLimitMin,
      },
      picked.map((p) => p.no),
    )
    createBook(book)
    navigate(`/exam/${book.id}`)
  }

  const launchCustom = (event: React.FormEvent) => {
    event.preventDefault()
    const presetQuota =
      scope === 'random' && mode === 'huawei-od' && count === 3 && levels.length === 3
        ? { Easy: 1, Medium: 1, Hard: 1 }
        : scope === 'random' && mode === 'interview-90' && count === 2
          ? { Medium: 1, Hard: 1 }
          : undefined
    const picked = pickExamProblems(problems, {
      pool,
      scope,
      order,
      levels,
      count,
      quota: presetQuota,
      wrongNos,
    })
    if (!picked.length) {
      toast('当前筛选条件下没有可用题目，请放宽题库或难度范围', 'error')
      return
    }
    const book = createExamBook(
      {
        name,
        mode,
        ioMode,
        pool,
        scope,
        order,
        levels,
        timeLimitMin,
      },
      picked.map((p) => p.no),
    )
    createBook(book)
    navigate(`/exam/${book.id}`)
  }

  const toggleLevel = (lvl: Level) => {
    setLevels((prev) => {
      if (prev.includes(lvl)) {
        return prev.length === 1 ? prev : prev.filter((item) => item !== lvl)
      }
      return [...prev, lvl]
    })
  }

  return (
    <div className="page exam-page">
      <header className="page-head">
        <div>
          <h1>模拟测试与考试本</h1>
          <p>
            真实面试与机考环境：考试本完全独立存档，不保留历史做题痕迹，考场内隐藏解析、精讲、标签与 AI 判题。
          </p>
        </div>
      </header>

      <div className="exam-notice" role="status">
        <ShieldCheck />
        <span>
          严格面试隔离已启用：进入考场编辑器完全空白（不提供任何代码模板），ACM 模式采用标准空格与多行输入输出格式，交卷后才开放解析与成绩单。
        </span>
      </div>

      <section className="exam-section">
        <h2 className="section-title">常用测试模式</h2>
        <div className="exam-presets">
          {EXAM_PRESETS.map((preset) => (
            <div
              key={preset.id}
              className={`exam-preset${mode === preset.id ? ' active' : ''}`}
            >
              <div className="exam-preset__head">
                <h3 className="exam-preset__title">{preset.title}</h3>
                <span
                  className="exam-badge"
                  data-tone={preset.ioMode === 'acm' ? 'accent' : 'neutral'}
                >
                  {preset.ioMode === 'acm' ? 'ACM' : '核心代码'}
                </span>
              </div>
              <p className="exam-preset__desc">{preset.summary}</p>
              <div className="exam-preset__actions">
                <button
                  type="button"
                  className="btn btn--sm btn--primary"
                  onClick={() => launchPreset(preset)}
                >
                  <Play /> 立即开考
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => applyPreset(preset)}
                >
                  调整参数
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="exam-section">
        <div className="exam-section__head">
          <h2 className="section-title">创建考试本</h2>
          <span className="mono exam-candidate-count">
            符合条件：{candidates.length} 题
          </span>
        </div>

        <form className="exam-builder" onSubmit={launchCustom}>
          <div className="exam-form-grid">
            <div className="exam-field">
              <label htmlFor="exam-name">考试本名称</label>
              <input
                id="exam-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="留空自动命名，如：Hot 100 · 全量重刷"
              />
            </div>

            <div className="exam-field">
              <label htmlFor="exam-pool">题库范围</label>
              <select
                id="exam-pool"
                value={pool}
                onChange={(e) => setPool(e.target.value as ExamPoolId)}
              >
                {EXAM_POOLS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}（{item.description}）
                  </option>
                ))}
              </select>
            </div>

            <div className="exam-field">
              <label htmlFor="exam-limit">答题限时</label>
              <select
                id="exam-limit"
                value={timeLimitMin === null ? 'none' : String(timeLimitMin)}
                onChange={(e) =>
                  setTimeLimitMin(e.target.value === 'none' ? null : Number(e.target.value))
                }
              >
                {TIME_LIMIT_OPTIONS.map((opt) => (
                  <option
                    key={opt.value === null ? 'none' : opt.value}
                    value={opt.value === null ? 'none' : String(opt.value)}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="exam-field">
              <span>答题方式</span>
              <div className="exam-seg" role="group" aria-label="答题方式">
                <button
                  type="button"
                  className={ioMode === 'core' ? 'active' : ''}
                  aria-pressed={ioMode === 'core'}
                  onClick={() => setIoMode('core')}
                >
                  核心代码模式
                </button>
                <button
                  type="button"
                  className={ioMode === 'acm' ? 'active' : ''}
                  aria-pressed={ioMode === 'acm'}
                  onClick={() => setIoMode('acm')}
                >
                  ACM 模式（stdin/stdout）
                </button>
              </div>
            </div>

            <div className="exam-field">
              <span>组卷范围</span>
              <div className="exam-seg" role="group" aria-label="组卷范围">
                <button
                  type="button"
                  className={scope === 'random' ? 'active' : ''}
                  aria-pressed={scope === 'random'}
                  onClick={() => setScope('random')}
                >
                  随机抽题
                </button>
                <button
                  type="button"
                  className={scope === 'full' ? 'active' : ''}
                  aria-pressed={scope === 'full'}
                  onClick={() => setScope('full')}
                >
                  全量刷题（{candidates.length} 题）
                </button>
              </div>
            </div>

            {scope === 'random' ? (
              <div className="exam-field">
                <label htmlFor="exam-count">抽取题数</label>
                <input
                  id="exam-count"
                  type="number"
                  min={1}
                  max={Math.max(1, Math.min(100, candidates.length || 50))}
                  value={count}
                  onChange={(e) =>
                    setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                  }
                />
              </div>
            ) : (
              <div className="exam-field">
                <span>出题顺序</span>
                <div className="exam-seg" role="group" aria-label="出题顺序">
                  <button
                    type="button"
                    className={order === 'sequential' ? 'active' : ''}
                    aria-pressed={order === 'sequential'}
                    onClick={() => setOrder('sequential')}
                  >
                    题库顺序
                  </button>
                  <button
                    type="button"
                    className={order === 'random' ? 'active' : ''}
                    aria-pressed={order === 'random'}
                    onClick={() => setOrder('random')}
                  >
                    随机打乱
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="exam-builder__foot">
            <div className="exam-levels" role="group" aria-label="难度筛选">
              {(['Easy', 'Medium', 'Hard'] as Level[]).map((lvl) => {
                const active = levels.includes(lvl)
                return (
                  <button
                    key={lvl}
                    type="button"
                    className={`exam-lvl-btn${active ? ' active' : ''}`}
                    data-level={lvl}
                    aria-pressed={active}
                    onClick={() => toggleLevel(lvl)}
                  >
                    {active ? <Check /> : null}
                    {LEVEL_LABEL[lvl]}
                  </button>
                )
              })}
            </div>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={candidates.length === 0}
            >
              <Plus /> 创建并进入考场
            </button>
          </div>
        </form>
      </section>

      <section className="exam-section">
        <div className="exam-section__head">
          <h2 className="section-title">我的考试本</h2>
          <span className="mono dim">{books.length} 份</span>
        </div>

        {books.length === 0 ? (
          <div className="empty">
            <div className="empty__mark">卷</div>
            <h3>还没有考试本</h3>
            <p>可以从上方选一个常用测试模式直接开考，或者自定义一份全量重刷考试本。</p>
          </div>
        ) : (
          <div className="exam-books">
            {books.map((book) => {
              const s = summarizeExam(book)
              const finished = book.finishedAt != null
              const pct = s.total > 0 ? Math.round((s.passed / s.total) * 100) : 0
              const poolLabel = EXAM_POOLS.find((p) => p.id === book.pool)?.label ?? book.pool
              return (
                <article className="exam-book-card" key={book.id}>
                  <div className="exam-book-card__head">
                    <div className="exam-book-card__titles">
                      <h3>{book.name}</h3>
                      <div className="exam-book-card__badges">
                        <span
                          className="exam-badge"
                          data-tone={finished ? 'pass' : 'accent'}
                        >
                          {finished ? '已交卷' : '进行中'}
                        </span>
                        <span className="exam-badge" data-tone={book.ioMode === 'acm' ? 'accent' : 'neutral'}>
                          {book.ioMode === 'acm' ? 'ACM 模式' : '核心代码'}
                        </span>
                        <span className="exam-badge" data-tone="neutral">
                          {poolLabel} · {book.scope === 'full' ? '全量' : `${s.total} 题`}
                        </span>
                      </div>
                    </div>
                    <div className="exam-book-card__time mono">
                      <Clock />
                      {formatClock(book.elapsedSec)}
                      {book.timeLimitMin ? ` / ${book.timeLimitMin}m` : ''}
                    </div>
                  </div>

                  <div className="exam-book-card__progress">
                    <div className="exam-bar-track" aria-hidden="true">
                      <div className="exam-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="mono exam-book-card__stat">
                      通过 {s.passed}/{s.total} · 已作答 {s.attempted}
                    </span>
                  </div>

                  <div className="exam-book-card__actions">
                    <button
                      type="button"
                      className="btn btn--sm btn--primary"
                      onClick={() => navigate(`/exam/${book.id}`)}
                    >
                      <Play /> {finished ? '查看成绩单' : '继续测试'}
                    </button>

                    {confirmResetId === book.id ? (
                      <div className="exam-inline-confirm">
                        <button
                          type="button"
                          className="btn btn--sm btn--danger"
                          onClick={() => {
                            resetBook(book.id)
                            setConfirmResetId(null)
                            toast('已清空本卷所有做题痕迹，从头开始', 'success')
                            navigate(`/exam/${book.id}`)
                          }}
                        >
                          确认清空重刷
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => setConfirmResetId(null)}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          setConfirmDeleteId(null)
                          setConfirmResetId(book.id)
                        }}
                      >
                        <RotateCcw /> 清空重刷
                      </button>
                    )}

                    {confirmDeleteId === book.id ? (
                      <div className="exam-inline-confirm">
                        <button
                          type="button"
                          className="btn btn--sm btn--danger"
                          onClick={() => {
                            deleteBook(book.id)
                            setConfirmDeleteId(null)
                            toast('已删除考试本')
                          }}
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--sm"
                        aria-label={`删除考试本 ${book.name}`}
                        onClick={() => {
                          setConfirmResetId(null)
                          setConfirmDeleteId(book.id)
                        }}
                      >
                        <Trash2 /> 删除
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
