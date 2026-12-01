import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  Clock,
  X,
} from 'lucide-react'
import { useData } from '../lib/data'
import { useProgress } from '../lib/progress'
import { useToast } from '../lib/toast'
import { loadUiFlag, loadUiNumber, saveUiFlag } from '../lib/ui'
import { Odometer, Reveal, withViewTransition } from '../lib/motion'
import { Heatmap, streakOf } from '../components/Heatmap'
import { LevelBadge, ProgressRing, TierBadge } from '../components/ui'
import { sortByPath } from '../lib/path'
import {
  LEVEL_LABEL,
  cn,
  dateKey,
  formatDuration,
  isDue,
  nextReviewAt,
  relativeDay,
  shortDate,
  todayKey,
} from '../lib/utils'
import '../styles/today-v2.css'

const DAY_MS = 86400000
/** 每天的目标时长预算：按「一道题 30 分钟」折算，超出就在计划卡里说一句 */
const MINUTES_PER_GOAL = 30
/** 断更多少天算「回归」，在 hero 下方给一张欢迎回来的卡 */
const WELCOME_GAP_DAYS = 14
/** 回归开场卡给几道热身题 */
const WARMUP_COUNT = 2

/**
 * 最近一次「有动作」的时间戳：每题打开记录和每日记录里取最大。
 *
 * relativeDay() 超过 30 天会退化成绝对日期 —— 断更 50 天的人永远看不到「50 天」，
 * 所以天数差在本文件里自己算（不往 lib 里加东西）。
 */
function lastActiveAt(
  problems: Record<string, { lastOpenedAt?: number }>,
  daily: Record<string, unknown>,
): number {
  let best = 0
  for (const state of Object.values(problems)) {
    const at = state?.lastOpenedAt
    if (typeof at === 'number' && Number.isFinite(at) && at > best) best = at
  }
  for (const key of Object.keys(daily)) {
    const at = new Date(`${key}T00:00:00`).getTime()
    if (Number.isFinite(at) && at > best) best = at
  }
  return best
}

function monthDay(ts: number): string {
  const date = new Date(ts)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function Today() {
  const { problems, byNo } = useData()
  const progress = useProgress()
  const { toast } = useToast()
  const navigate = useNavigate()
  const { data } = progress
  const today = progress.today()
  const streak = streakOf(data.daily)
  const plan = progress.todayPlan
  const planProblems = plan
    .map((no) => byNo.get(no))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
  /**
   * 「今天做过」的题：状态是已掌握、并且今天打开过或今天有通过的运行记录。
   *
   * 为什么不用 status === 'done' 直接算：热身题、重做已掌握的题本来就是 done，
   * 计划卡会立刻显示「2 / 2 已完成」，而今日目标只认「状态从非 done 变 done」，
   * 于是用户做完一道题，两个数字都不认账（回归者画像实测的原话是
   * 「我做了事，两个进度数字都不承认我」）。
   */
  const todayStart = todayKey()
  const touchedToday = (no: string) => {
    const state = data.problems[no]
    if (!state) return false
    if (state.lastOpenedAt && dateKey(state.lastOpenedAt) === todayStart) return true
    return state.runs.some((run) => dateKey(run.at) === todayStart)
  }
  const planDone = planProblems.filter(
    (p) => data.problems[p.no]?.status === 'done' && touchedToday(p.no),
  ).length
  /** 今天「做出来过」的题：今天新掌握的，加上今天跑通过的老题（重做 / 热身都算） */
  const solvedTodayCount = useMemo(() => {
    const set = new Set<string>()
    for (const [no, state] of Object.entries(data.problems)) {
      if (state.runs.some((run) => run.passed === true && dateKey(run.at) === todayStart)) {
        set.add(no)
      }
    }
    return set.size
  }, [data.problems, todayStart])
  const goalCount = Math.max(today.solved, solvedTodayCount)

  /**
   * 跨天承接：昨天（或最近一次）计划里没做完的题。
   *
   * 画像实测（熟练者）：过了零点打开，今日计划是空的，昨天剩的 3 道像被吞了 ——
   * 用户得自己回题库重挑一遍。这里只给一个「接过来」的按钮，不自动排（免得计划自己变）。
   */
  const carry = useMemo(() => {
    const keys = Object.keys(data.plans)
      .filter((key) => key < todayStart)
      .sort()
    const lastKey = keys[keys.length - 1]
    if (!lastKey) return { key: '', list: [] as string[] }
    const list = (data.plans[lastKey] ?? []).filter(
      (no) => (data.problems[no]?.status ?? 'todo') !== 'done',
    )
    return { key: lastKey, list }
  }, [data.plans, data.problems, todayStart])
  const planSet = new Set(plan)

  // 学习路线只算精选题：全量题库 4500 道，用它算进度没有意义
  const curated = problems.filter((p) => p.curated)
  const solved = curated.filter((p) => data.problems[p.no]?.status === 'done').length
  const wrong = problems.filter((p) => data.problems[p.no]?.wrong)
  const due = wrong
    .filter((p) => isDue(data.problems[p.no]))
    .sort((a, b) => (nextReviewAt(data.problems[a.no]) ?? 0) - (nextReviewAt(data.problems[b.no]) ?? 0))

  // 排题候选：跳过已掌握的，也跳过「已到期的错题」—— 那批归错题本催，
  // 在今日计划里再排一遍只会让计划看起来「又是这道」。
  const pathQueue = sortByPath(curated).filter((p) => {
    const state = data.problems[p.no]
    if ((state?.status ?? 'todo') === 'done') return false
    if (state && isDue(state)) return false
    return true
  })
  const pathHead = pathQueue[0]

  const goal = data.settings.dailyGoal
  // 目标被手改成 0 / 负数时，排题数量别跟着变成 0
  const planCount = Math.max(1, goal)
  const budgetMin = planCount * MINUTES_PER_GOAL
  const planEstMin = planProblems.reduce((sum, p) => sum + (p.estMin ?? 0), 0)
  const overMin = planEstMin - budgetMin
  // 主入口永远是「第 1 道还没做的」；全做完了就回到第 1 道（重做一遍）
  const firstOpen =
    planProblems.find((p) => (data.problems[p.no]?.status ?? 'todo') !== 'done') ??
    planProblems[0]

  const lastOpened = useMemo(() => {
    let best: { no: string; at: number } | null = null
    for (const [no, state] of Object.entries(data.problems)) {
      if (state.lastOpenedAt && (!best || state.lastOpenedAt > best.at)) {
        best = { no, at: state.lastOpenedAt }
      }
    }
    return best ? byNo.get(best.no) ?? null : null
  }, [byNo, data.problems])

  /* ---------------------------------------------------------------- 回归开场 */
  // 打开页面那一刻的时间：断更天数、备份提醒都按它算。
  // 放进 state 初始化里，渲染期就不再反复调 Date.now()（React Compiler 的 purity 规则）。
  const [now] = useState(() => Date.now())
  const activeAt = lastActiveAt(data.problems, data.daily)
  const gapDays = activeAt ? Math.floor((now - activeAt) / DAY_MS) : 0
  const lastSeenAt =
    Math.max(
      lastOpened ? data.problems[lastOpened.no]?.lastOpenedAt ?? 0 : 0,
      0,
    ) || activeAt
  const [welcomeDismissed, setWelcomeDismissed] = useState(() =>
    loadUiFlag(`welcome.${todayKey()}`),
  )

  // 热身题：先挑「以前做过 / 已掌握的简单题」，最久没碰的排前面；
  // 不够再拿路线最前面的题补 —— 断更的人最怕一上来就是中等题。
  const warmup: typeof curated = []
  const warmupSeen = new Set<string>()
  const pushWarmup = (p: (typeof curated)[number]) => {
    if (warmup.length >= WARMUP_COUNT || warmupSeen.has(p.no)) return
    warmupSeen.add(p.no)
    warmup.push(p)
  }
  const familiar = sortByPath(curated).filter((p) => {
    if (p.level !== 'Easy' || planSet.has(p.no)) return false
    const state = data.problems[p.no]
    if (!state || isDue(state)) return false
    return state.status === 'done' || Boolean(state.lastOpenedAt)
  })
  familiar.sort(
    (a, b) =>
      (data.problems[a.no]?.lastOpenedAt ?? 0) - (data.problems[b.no]?.lastOpenedAt ?? 0),
  )
  familiar.forEach(pushWarmup)
  pathQueue.slice(0, WARMUP_COUNT * 2).forEach(pushWarmup)

  const showWelcome =
    !welcomeDismissed && gapDays >= WELCOME_GAP_DAYS && warmup.length > 0

  const addWarmup = () => {
    withViewTransition(() => {
      warmup.forEach((p) => progress.addToPlan(p.no))
    })
    saveUiFlag(`welcome.${todayKey()}`, true)
    setWelcomeDismissed(true)
    toast(`已把 ${warmup.length} 道热身题排进今日计划`, 'success')
  }

  const warmupHint = (no: string): string => {
    const state = data.problems[no]
    if (state?.lastOpenedAt) return `上次 ${relativeDay(state.lastOpenedAt)}`
    if (state?.status === 'done') return '以前做过'
    return '路线开头'
  }

  const tiers = ['P0', 'P1', 'P2', 'P3'].map((tier) => {
    const list = problems.filter((p) => p.tier === tier)
    const done = list.filter((p) => data.problems[p.no]?.status === 'done').length
    return { tier, total: list.length, done }
  })

  const generatePlan = () => {
    const next = pathQueue.slice(0, planCount)
    if (!next.length) {
      toast('整条路线都刷完了', 'success')
      return
    }
    withViewTransition(() => {
      progress.setPlan(todayKey(), next.map((p) => p.no))
    })
    toast(`按学习路线排了 ${next.length} 道，从「${next[0].category}」开始`, 'success')
  }

  // 进度条统一从 0 长出来：首帧 0，下一帧到真实值
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true))
    return () => window.cancelAnimationFrame(frame)
  }, [])

  // 目标为 0 / 负数（脏数据）时不进入完成态，也不让百分比变成 NaN
  const goalDone = goal > 0 && goalCount >= goal
  const goalPct = goal > 0 ? Math.min(100, (goalCount / goal) * 100) : 0

  /**
   * 今日目标达成的庆祝只播一次。
   * 标记落 localStorage（lc.ui.celebrate.<todayKey>），刷新页面就不再播；
   * ref 只用来挡住 StrictMode 的双跑，不能替代 localStorage。
   */
  const [celebrate, setCelebrate] = useState(false)
  // 备份提醒：>7 天没导出且没被关掉过
  const [lastExport] = useState(() => loadUiNumber('lastExport', 0))
  const [backupDismissed, setBackupDismissed] = useState(() => loadUiFlag('backup.dismissed'))
  const backupDue =
    !backupDismissed && (lastExport === 0 || now - lastExport > 7 * DAY_MS)
  const celebratedRef = useRef(false)
  // key 带上目标值：当天把目标从 3 改成 1 后应该能再庆祝一次（reviewer 提的）
  const celebrateKey = `celebrate.${todayKey()}.${goal}`
  useEffect(() => {
    if (!goalDone || celebratedRef.current) return
    if (loadUiFlag(celebrateKey)) return
    celebratedRef.current = true
    saveUiFlag(celebrateKey, true)
    setCelebrate(true)
  }, [celebrateKey, goalDone])

  return (
    <div className="page today-page">
      <section className="hero">
        <div>
          <div className="hero__kicker fade">
            {/* 日期是上下文，问候语不是：删掉「下午好」，也删掉前面那道装饰短横线 */}
            <span className="eyebrow">{shortDate()}</span>
          </div>
          {/* 按行显现：整行从下往上顶出来，第二行晚一拍 */}
          <h1>
            <span className="hero__line" style={{ '--line-delay': '40ms' } as CSSProperties}>
              <span>今天，把一道题</span>
            </span>
            <span className="hero__line" style={{ '--line-delay': '150ms' } as CSSProperties}>
              <span>
                <span className="accent">想透</span>，而不是刷过。
              </span>
            </span>
          </h1>
        </div>
        <div className="hero__side fx-clip-up">
          <div className="hero__date">
            {streak > 0
              ? `已连续学习 ${streak} 天`
              : gapDays >= WELCOME_GAP_DAYS
                ? `中断 ${gapDays} 天，今天重新开始`
                : '从今天开始记录'}
          </div>
          <div className="hero__quote">
            「看懂 → 默写 → 变形」三遍法：一题 40 分钟，比连刷十题有用。
          </div>
        </div>
      </section>

      {/* 回归开场：断更 ≥14 天才有。先说「你上次是 N 天前」，再给 2 道热身题 */}
      {showWelcome ? (
        <section className="card welcome-back" aria-labelledby="welcome-title">
            <h2 className="welcome-back__title" id="welcome-title">
            欢迎回来 · 你上次是 {gapDays} 天前
          </h2>
          <p className="welcome-back__text">
            上次打开是 {monthDay(lastSeenAt)}。{solved} 道已掌握的题都还在 ——
            今天先做 {warmup.length} 道以前做过的简单题，把手指找回来。
          </p>
          <div className="welcome-back__problems">
            {warmup.map((problem) => (
              <Link
                key={problem.no}
                className="welcome-back__problem"
                to={`/problems/${problem.no}`}
              >
                <span className="mono">No.{problem.no}</span>
                <span className="welcome-back__problem-title">{problem.title}</span>
                <small>
                  {LEVEL_LABEL[problem.level]} · {warmupHint(problem.no)}
                </small>
              </Link>
            ))}
          </div>
          <div className="welcome-back__actions">
            <button
              className="btn btn--primary"
              data-magnetic
              onClick={addWarmup}
              aria-label={`把 ${warmup.length} 道热身题加入今日计划`}
            >
              先热身 {warmup.length} 道
            </button>
            <Link className="btn" to="/problems">
              自己挑题
            </Link>
          </div>
        </section>
      ) : null}

      {/* 统计条是入口不是展板：外层 Reveal 只负责交错动画，真正可点的是里面的 <a>；
          用链接而不是按钮 —— Ctrl/⌘+点击能开新标签，右键也能复制地址 */}
      <div className="stats-strip">
        <Reveal className="stat-slot" index={0}>
          <Link className="stat stat--link" to="/problems?status=done">
            <div className="stat__value num">
              <Odometer value={solved} />
              <small>
                / <Odometer value={curated.length} /> 题
              </small>
            </div>
            <div className="stat__label">已掌握</div>
          </Link>
        </Reveal>
        <Reveal className="stat-slot" index={1}>
          <Link className="stat stat--link" to="/stats">
            <div className="stat__value num">
              <Odometer value={streak} />
              <small>天</small>
            </div>
            <div className="stat__label">连续学习</div>
          </Link>
        </Reveal>
        <Reveal className="stat-slot" index={2}>
          <Link className="stat stat--link" to="/stats">
            <div className="stat__value num">
              <Odometer value={today.runs} />
              <small>次</small>
            </div>
            <div className="stat__label">今日运行</div>
          </Link>
        </Reveal>
        <Reveal className="stat-slot" index={3}>
          <Link className="stat stat--link" to="/review">
            <div className={cn('stat__value num', wrong.length > 0 && 'stat__value--alert')}>
              <Odometer value={wrong.length} />
              <small>道</small>
            </div>
            <div className="stat__label">错题待消化</div>
          </Link>
        </Reveal>
      </div>

      <div className="today-grid">
        <div className="stack">
          {/* 1. 待复习：今天最紧急的一块，放最上面（以前在折叠线以下）。
              没有到期错题时降到「继续上次」之后 —— 新用户第一眼看到的应该是「排计划」，
              而不是一张「暂时没有到期的错题」的空卡。 */}
          <Reveal
            as="section"
            className={cn('card', 'review-priority', due.length === 0 && 'review-priority--clear')}
            style={{ order: due.length ? 0 : 3 }}
          >
            <div className="card__head">
              <div>
                <h2 className="card__title">
                  待复习
                </h2>
              </div>
              <Link to="/review" className="card__link">
                错题本 <ArrowRight />
              </Link>
            </div>
            <div className="card__body">
              <div className="review-teaser">
                <div className="review-teaser__num">
                  <Odometer value={due.length} />
                </div>
                <div className="review-teaser__text">
                  <strong>
                    {due.length ? `到期 ${due.length} 道` : '暂时没有到期的错题'}
                  </strong>
                  {due.length
                    ? '先重做一遍，再决定「通过」还是继续留在错题本。'
                    : '记错的题当天就能重做，复习过一次后按 1 / 3 / 7 / 15 / 30 天再到期。'}
                </div>
                {due.length ? (
                  <Link
                    className="btn btn--primary"
                    to="/review?start=1"
                    aria-label={`开始复习 ${due.length} 道到期错题`}
                  >
                    开始复习 {due.length} 道 <ArrowRight />
                  </Link>
                ) : (
                  <Link className="btn btn--sm" to="/review">
                    看看全部错题
                  </Link>
                )}
              </div>
            </div>
          </Reveal>

          {/* 2. 今日计划：卡头就是唯一的「开始第 1 题」，不再让人去页面底部找「下一题」 */}
          <Reveal as="section" className="card" delay={60}>
            <div className="card__head">
              <div>
                <h2 className="card__title">
                  今日计划
                </h2>
              </div>
              <div className="card__head-actions">
                <span className="card__count">
                  {planProblems.length ? (
                    <>
                      <Odometer value={planDone} /> / <Odometer value={planProblems.length} /> 今天完成
                    </>
                  ) : (
                    `目标 ${goal} 题`
                  )}
                </span>
                <Link to="/problems" className="card__link">
                  去题库挑题 <ArrowRight />
                </Link>
              </div>
            </div>

            {planProblems.length === 0 ? (
              <div className="empty empty--compact">
                <div className="empty__mark">计</div>
                <h2>今天还没有排题</h2>
                <p>
                  {pathHead
                    ? `按学习路线，下一道是「${pathHead.category}」里的题。`
                    : '整条路线都刷完了。'}
                </p>
                <div className="empty__actions">
                  <button className="btn btn--primary" data-magnetic onClick={generatePlan}>
                    按路线排 {planCount} 题
                  </button>
                  <Link className="btn" to="/problems">
                    浏览题库
                  </Link>
                </div>
                {carry.list.length ? (
                  <p className="plan-budget__note plan-carry">
                    上次计划还剩 {carry.list.length} 道没做完：
                    {carry.list
                      .slice(0, 3)
                      .map((no) => byNo.get(no)?.title ?? no)
                      .join('、')}
                    {carry.list.length > 3 ? ' 等' : ''}。
                    <button
                      className="btn btn--sm plan-carry__btn"
                      onClick={() => {
                        withViewTransition(() => progress.setPlan(todayKey(), carry.list))
                        toast(`已把上次没做完的 ${carry.list.length} 道接到今天`, 'success')
                      }}
                    >
                      接过来
                    </button>
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                <div className="plan-start-row">
                  <button
                    className="btn btn--primary plan-start"
                    data-magnetic
                    onClick={() => firstOpen && navigate(`/problems/${firstOpen.no}`)}
                    aria-label={
                      firstOpen ? `开始第 1 题：${firstOpen.title}` : '开始今天的第 1 题'
                    }
                  >
                    <ArrowRight /> 开始第 1 题 · {firstOpen?.title}
                  </button>
                  <span className="plan-budget">
                    {planEstMin > 0
                      ? `共 ${planProblems.length} 道 · 预估合计 ${planEstMin} 分钟`
                      : `共 ${planProblems.length} 道`}
                  </span>
                </div>
                {overMin > 0 ? (
                  <p className="plan-budget__note">
                    比今天的目标预算（{budgetMin} 分钟）多 {overMin} 分钟，做不完的留到明天。
                  </p>
                ) : null}
                <div>
                  {planProblems.map((problem) => {
                    const state = data.problems[problem.no]
                    const done = state?.status === 'done'
                    const touched =
                      Boolean(state?.lastOpenedAt) ||
                      (state?.attempts ?? 0) > 0 ||
                      done
                    return (
                      <div
                        className="plan-item"
                        key={problem.no}
                        style={{ viewTransitionName: `plan-${problem.no}` }}
                      >
                        <button
                          className={`plan-check${done ? ' done' : ''}`}
                          onClick={() =>
                            withViewTransition(() =>
                              progress.setStatus(problem.no, done ? 'todo' : 'done'),
                            )
                          }
                          aria-label={done ? '标记为未完成' : '标记为已掌握'}
                        >
                          <Check />
                        </button>
                        <div className="plan-item__main">
                          <Link to={`/problems/${problem.no}`} className="plan-item__title">
                            {problem.title}
                          </Link>
                          <div className="plan-item__meta">
                            <span className="mono">No.{problem.no}</span>
                            <LevelBadge level={problem.level} />
                            <span>{problem.category}</span>
                            {problem.estMin ? (
                              <>
                                <span>·</span>
                                <Clock style={{ width: 10, height: 10 }} />
                                <span>{problem.estMin} 分钟</span>
                              </>
                            ) : null}
                            <span>·</span>
                            <span
                              className={cn(
                                'plan-item__seen',
                                !touched && 'plan-item__seen--never',
                              )}
                            >
                              {done && !touchedToday(problem.no)
                                ? '以前做过 · 今天还没做'
                                : touched
                                  ? `上次做过${
                                      state?.lastOpenedAt
                                        ? ` · ${relativeDay(state.lastOpenedAt)}`
                                        : ''
                                    }`
                                  : '没做过'}
                            </span>
                          </div>
                        </div>
                        <button
                          className="plan-item__remove"
                          onClick={() =>
                            withViewTransition(() => progress.removeFromPlan(problem.no))
                          }
                          aria-label="从今日计划移除"
                        >
                          <X />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </Reveal>

          {/* 3. 继续上次：降级成一行，把首屏让给「待复习 / 今日计划」 */}
          <Reveal as="section" className="card" delay={120}>
            <div className="card__head">
              <div>
                <h2 className="card__title">
                  继续上次
                </h2>
              </div>
              <span className="card__note">
                {lastOpened ? relativeDay(data.problems[lastOpened.no]?.lastOpenedAt) : '—'}
              </span>
            </div>
            <div className="card__body">
              {lastOpened ? (
                <div className="continue-row">
                  <div className="continue-row__main">
                    <Link
                      className="continue-row__title"
                      to={`/problems/${lastOpened.no}`}
                    >
                      {lastOpened.title}
                    </Link>
                    <div className="continue-row__meta">
                      <span className="mono">No.{lastOpened.no}</span>
                      <LevelBadge level={lastOpened.level} />
                      <TierBadge tier={lastOpened.tier} />
                      <span>·</span>
                      <span>
                        已累计 {formatDuration(data.problems[lastOpened.no]?.timeSpentSec ?? 0)}
                      </span>
                    </div>
                  </div>
                  <button
                    className="btn btn--sm"
                    onClick={() => navigate(`/problems/${lastOpened.no}`)}
                    aria-label={`继续上次：${lastOpened.title}`}
                  >
                    打开 <ArrowRight />
                  </button>
                </div>
              ) : (
                <div className="review-teaser">
                  <div className="review-teaser__text">
                    <strong>还没有打开过题目</strong>
                    从 P0 的「两数之和」开始，先读题面，再看精讲。
                  </div>
                  <Link className="btn btn--sm" to="/problems/1">
                    打开
                  </Link>
                </div>
              )}
            </div>
          </Reveal>
        </div>

        <div className="stack">
          <Reveal as="section" className="card" delay={40}>
            <div className="card__head">
              <div className="card__title">分级进度</div>
              <span className="card__note">
                {solved} / {curated.length}
              </span>
            </div>
            <div className="card__body card__body--row">
              <ProgressRing value={solved} total={curated.length} size={88} />
              <div className="grow">
                {tiers.map(({ tier, total, done }) => (
                  <div className="tier-row" key={tier}>
                    <span className="tier-row__name">{tier}</span>
                    <div className="tier-bar">
                      <span
                        style={{
                          width: `${total && mounted ? (done / total) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <span className="tier-row__value">
                      {done}/{total}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          <Reveal as="section" className="card" delay={100}>
            <div className="card__head">
              <div className="card__title">学习热力</div>
              <span className="card__note">近 16 周</span>
            </div>
            <div className="card__body">
              <Heatmap daily={data.daily} weeks={16} />
              <div className="card__foot">
                {streak > 0
                  ? `连续 ${streak} 天，别断在今天。`
                  : '今天运行一次代码，就开始计时。'}
              </div>
            </div>
          </Reveal>

          <Reveal
            as="section"
            className={cn(
              'card',
              goalDone && 'card--goal-done',
              celebrate && 'card--goal-celebrate',
            )}
            delay={160}
          >
            <div className="card__head">
              <div className="card__title">今日目标</div>
              {goalDone ? (
                <span className="goal-chip">
                  <Check aria-hidden="true" /> 今日完成
                </span>
              ) : null}
            </div>
            <div className="card__body">
              <div className="goal-row">
                <span className="num goal__value">
                  <Odometer value={goalCount} />
                </span>
                {goalDone ? (
                  <span className="goal__check" aria-hidden="true">
                    <Check />
                  </span>
                ) : null}
                <span className="goal__unit">/ {goal} 题</span>
              </div>
              <div className="goal-bar">
                <div style={{ width: `${mounted ? goalPct : 0}%` }} />
              </div>
              <div className="goal-actions">
                <button
                  className="btn btn--sm"
                  onClick={() => {
                    if (pathHead) navigate(`/problems/${pathHead.no}`)
                    else navigate('/problems')
                  }}
                  title={
                    pathHead
                      ? `路线下一题：${pathHead.category} · ${pathHead.title}`
                      : '路线已刷完'
                  }
                  aria-label={pathHead ? `路线下一题：${pathHead.title}` : '路线已刷完'}
                >
                  <ArrowRight /> 路线下一题
                </button>
                <Link className="btn btn--sm" to="/stats">
                  看统计
                </Link>
              </div>
            </div>
          </Reveal>
        </div>
      </div>

      {/* 进度只在本机：超过 7 天没备份给一次轻提示（可关掉，关掉后不再出现）。
          放在两栏之后 —— 它不该把「待复习」挤到折叠线以下。 */}
      {backupDue ? (
        <div className="backup-nudge">
          <span>
            进度只存在这台电脑的浏览器里。
            {lastExport
              ? `上次备份是 ${Math.floor((now - lastExport) / DAY_MS)} 天前。`
              : '还没备份过。'}
          </span>
          <button
            className="btn btn--sm"
            onClick={() => window.dispatchEvent(new CustomEvent('lc:open-settings'))}
          >
            去备份
          </button>
          <button
            className="backup-nudge__close"
            aria-label="不再提醒备份"
            onClick={() => {
              saveUiFlag('backup.dismissed', true)
              setBackupDismissed(true)
            }}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  )
}
