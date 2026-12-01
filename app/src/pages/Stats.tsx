import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../lib/data'
import { useProgress } from '../lib/progress'
import { Odometer, Reveal } from '../lib/motion'
import { Heatmap, streakOf } from '../components/Heatmap'
import { LevelBadge, ProgressRing } from '../components/ui'
import type { Problem, ProblemState } from '../lib/types'
import { cn, dateKey, formatDuration, isDue, LEVEL_RANK } from '../lib/utils'
import { sortByPath, topicMeta } from '../lib/path'
import '../styles/stats-v2.css'

/**
 * 统计页的口径都在这个文件里，改数字前先读这段。
 *
 * 1. 通过率 = 通过次数 / 运行次数（含历史数据）。
 *    存档里有两个来源：`runs[]`（每次运行一条，passed 三态）和 `attempts/passes` 两个计数。
 *    老版本对 passes 重复计数过（expert 存档 passes 求和 1187 > attempts 1184），
 *    所以两边打架时一律以 runs[] 为准：992 / 1184 = 83.8%。
 *    没有 runs[]（v2 老存档迁移上来是空的）时才回落到 attempts 计数，
 *    并把 passes 截断到 attempts —— 这样永远不会出现「100% 通过率」这种假数字。
 * 2. 专题掌握度默认分母是「精选 365」（有精讲、构成学习路线的那批），
 *    因为全量 4504 里的长尾题不是这个 App 让用户练的东西：动态规划 17/716 没有决策价值，
 *    17/50 才有。想按全量看可以切「全量」。
 * 3. 每行的「均用时」= 累计用时 / 运行次数，分母和通过率同一个，避免两个口径打架。
 * 4. 「到期」只数错题里 isDue() 为真的（错题 + 到了复习间隔）。
 */

/** 一个范围（专题 / 全站 / 精选）的汇总，专题行和顶部总进度共用同一个算法 */
interface ScopeStats {
  total: number
  done: number
  wrong: number
  due: number
  /** runs[] 里的运行条数 */
  runs: number
  /** runs[] 里 passed === true 的条数 */
  runPassed: number
  attempts: number
  passes: number
  seconds: number
}

const EMPTY_STATS: ScopeStats = {
  total: 0,
  done: 0,
  wrong: 0,
  due: 0,
  runs: 0,
  runPassed: 0,
  attempts: 0,
  passes: 0,
  seconds: 0,
}

function aggregate(
  list: Problem[],
  states: Record<string, ProblemState>,
): ScopeStats {
  const out: ScopeStats = { ...EMPTY_STATS, total: list.length }
  list.forEach((problem) => {
    const state = states[problem.no]
    if (!state) return
    if (state.status === 'done') out.done += 1
    if (state.wrong) out.wrong += 1
    if (isDue(state)) out.due += 1
    out.attempts += state.attempts
    out.passes += state.passes
    out.seconds += state.timeSpentSec
    const runs = state.runs ?? []
    out.runs += runs.length
    runs.forEach((run) => {
      if (run.passed === true) out.runPassed += 1
    })
  })
  return out
}

/**
 * 通过率：优先用 runs[]（每次运行一条，能对上存档），
 * 没有运行记录时回落到 attempts，并把 passes 截断到 attempts。
 */
function passRateOf(stats: ScopeStats): {
  rate: number | null
  source: 'runs' | 'attempts' | null
} {
  if (stats.runs > 0) return { rate: stats.runPassed / stats.runs, source: 'runs' }
  if (stats.attempts > 0) {
    const clamped = Math.min(stats.passes, stats.attempts)
    return { rate: clamped / stats.attempts, source: 'attempts' }
  }
  return { rate: null, source: null }
}

/** 平均每次运行的用时（秒）；没有运行记录返回 null */
function avgSecondsOf(stats: ScopeStats): number | null {
  const runs = stats.runs || stats.attempts
  if (!runs) return null
  return stats.seconds / runs
}

/** passes 求和超过 attempts 说明是旧版本重复计数，需要标出来 */
function isInconsistent(stats: ScopeStats): boolean {
  return stats.passes > stats.attempts
}

function pctText(rate: number | null): string {
  if (rate === null) return '—'
  const value = rate * 100
  if (value >= 99.95) return '100%'
  return `${value.toFixed(1)}%`
}

interface TopicStat {
  name: string
  stats: ScopeStats
  rate: number | null
  rateSource: 'runs' | 'attempts' | null
  avgSec: number | null
  inconsistent: boolean
}

export function Stats() {
  const { problems, tutorials } = useData()
  const { data } = useProgress()

  // 柱状图从 0 长起来
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true))
    return () => window.cancelAnimationFrame(frame)
  }, [])

  /** 专题掌握度的分母：精选 365（默认）还是全量 4504 */
  const [scope, setScope] = useState<'curated' | 'all'>('curated')
  /** 专题排序：按最弱（通过率升序）还是按题量（降序） */
  const [sort, setSort] = useState<'weak' | 'total'>('weak')
  const [expanded, setExpanded] = useState(false)

  const curated = useMemo(() => problems.filter((p) => p.curated), [problems])

  const totals = useMemo(() => aggregate(problems, data.problems), [problems, data.problems])
  const curatedTotals = useMemo(
    () => aggregate(curated, data.problems),
    [curated, data.problems],
  )
  const passRate = passRateOf(totals)
  const inconsistent = isInconsistent(totals)
  const learning = problems.filter((p) => data.problems[p.no]?.status === 'learning').length
  // 本周「看答案」次数：定位是「先想 20 分钟」，看答案是个值得看的学习信号
  const weekStart = Date.now() - 7 * 86400000
  const revealedThisWeek = Object.values(data.problems).filter(
    (p) => (p.revealed?.lastAt ?? 0) >= weekStart,
  ).length
  const streak = streakOf(data.daily)
  const readDocs = data.readDocs.length
  /** 空进度：新用户进来不该看到一屏 0，先给 3 道能立刻做的题 */
  const blank =
    totals.attempts === 0 && totals.done === 0 && learning === 0 && totals.wrong === 0

  const tiers = ['P0', 'P1', 'P2', 'P3', '基础', '进阶'].map((tier) => {
    const list = problems.filter((p) => p.tier === tier)
    const done = list.filter((p) => data.problems[p.no]?.status === 'done').length
    return { tier, total: list.length, done }
  })

  const levels = (['Easy', 'Medium', 'Hard'] as const).map((level) => {
    const list = problems.filter((p) => p.level === level)
    const done = list.filter((p) => data.problems[p.no]?.status === 'done').length
    return { level, total: list.length, done }
  })

  const topics = useMemo<TopicStat[]>(() => {
    const source = scope === 'curated' ? curated : problems
    const grouped = new Map<string, Problem[]>()
    source.forEach((problem) => {
      const list = grouped.get(problem.category)
      if (list) list.push(problem)
      else grouped.set(problem.category, [problem])
    })
    return Array.from(grouped.entries()).map(([name, list]) => {
      const stats = aggregate(list, data.problems)
      const rate = passRateOf(stats)
      return {
        name,
        stats,
        rate: rate.rate,
        rateSource: rate.source,
        avgSec: avgSecondsOf(stats),
        inconsistent: isInconsistent(stats),
      }
    })
  }, [scope, curated, problems, data.problems])

  const sortedTopics = useMemo(() => {
    const list = [...topics]
    if (sort === 'weak') {
      // 没有运行记录的排最后（不知道强弱就不冒充弱项）
      list.sort((a, b) => {
        const ra = a.rate ?? Number.POSITIVE_INFINITY
        const rb = b.rate ?? Number.POSITIVE_INFINITY
        if (ra !== rb) return ra - rb
        return b.stats.total - a.stats.total
      })
    } else {
      list.sort((a, b) => b.stats.total - a.stats.total || b.stats.done - a.stats.done)
    }
    return list
  }, [topics, sort])
  const shownTopics = expanded ? sortedTopics : sortedTopics.slice(0, 12)
  const scopeTotal = scope === 'curated' ? curated.length : problems.length

  /** 空进度的起点：路线里的 P0，**先按难度（简单在前）**，同难度再按路线顺序。
      以前只按路线排，给零基础的人推的是「三数之和」这种中等题，和今日页排的简单题打架。 */
  const starters = useMemo(() => {
    const ordered = sortByPath(curated.filter((p) => p.tier === 'P0')).sort(
      (a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level],
    )
    const picked = ordered.slice(0, 3)
    if (picked.length >= 3) return picked
    for (const problem of sortByPath(curated).sort(
      (a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level],
    )) {
      if (picked.length >= 3) break
      if (!picked.some((p) => p.no === problem.no)) picked.push(problem)
    }
    return picked
  }, [curated])

  const ratings = useMemo(() => {
    const counts = { read: 0, recall: 0, variant: 0 }
    Object.values(data.problems).forEach((state) => {
      if (state.selfRating) counts[state.selfRating] += 1
    })
    return counts
  }, [data.problems])

  const last14 = useMemo(() => {
    const days: { key: string; label: string; runs: number; solved: number }[] = []
    for (let i = 13; i >= 0; i -= 1) {
      const date = new Date()
      date.setDate(date.getDate() - i)
      const key = dateKey(date.getTime())
      days.push({
        key,
        label: `${date.getMonth() + 1}/${date.getDate()}`,
        runs: data.daily[key]?.runs ?? 0,
        solved: data.daily[key]?.solved ?? 0,
      })
    }
    return days
  }, [data.daily])
  const maxRuns = Math.max(1, ...last14.map((d) => d.runs))

  return (
    <div className="page stats-page">
      <div className="page-head">
        <div>
          <h1>学习统计</h1>
          <p>数据只存在这台电脑的浏览器里，可随时在设置里导出。</p>
        </div>
      </div>

      <div className="stats-strip">
        <Reveal className="stat" index={0}>
          <div className="stat__value num">
            <Odometer value={curatedTotals.done} />
            <small>
              / <Odometer value={curated.length} />
            </small>
          </div>
          <div className="stat__label">已掌握（精选路线）</div>
        </Reveal>
        <Reveal className="stat" index={1}>
          <div className="stat__value num">
            <Odometer value={learning} />
          </div>
          <div className="stat__label">学习中</div>
        </Reveal>
        <Reveal className="stat" index={2}>
          <div className={cn('stat__value num', totals.wrong > 0 && 'stat__value--alert')}>
            <Odometer value={totals.wrong} />
          </div>
          <div className="stat__label">错题</div>
        </Reveal>
        <Reveal className="stat" index={3}>
          <div className="stat__value num">
            <Odometer value={totals.runs || totals.attempts} />
            <small>次运行</small>
          </div>
          <div className="stat__label">累计运行</div>
        </Reveal>
      </div>

      {blank ? (
        <Reveal as="section" className="card stats-starter" index={4}>
          <div className="card__head">
            <div className="card__title">建议从这 3 题开始</div>
            <span className="card__note">按学习路线的 P0 顺序，点一行直接进题</span>
          </div>
          <div className="card__body">
            <p className="card__hint">
              还没有任何运行记录。这三道是路线里最该先碰的 P0，做完一题今日页和这里就会开始有数。
            </p>
            <div className="starter-list">
              {starters.map((problem) => (
                <Link
                  key={problem.no}
                  to={`/problems/${problem.no}`}
                  className="starter-item"
                  title={`${topicMeta(problem.category).name} · ${topicMeta(problem.category).note}`}
                >
                  <span className="starter-item__no">{problem.no}</span>
                  <span className="starter-item__title">{problem.title}</span>
                  <LevelBadge level={problem.level} />
                  <span className="starter-item__tier">{problem.tier}</span>
                </Link>
              ))}
            </div>
          </div>
        </Reveal>
      ) : null}

      <div className="stats-grid">
        <Reveal as="section" className="card" index={0}>
          <div className="card__head">
            <div className="card__title">总进度</div>
            <span className="card__note">{streak} 天连续</span>
          </div>
          <div className="card__body card__body--row">
            <ProgressRing value={curatedTotals.done} total={curated.length} size={104} stroke={7} />
            <div className="grow">
              <div className="stat-line">
                <span className="stat-line__label">精选路线</span>
                <span className="stat-line__value">
                  {curatedTotals.done} / {curated.length}
                </span>
              </div>
              <div className="stat-line">
                <span className="stat-line__label">全量题库</span>
                <span className="stat-line__value">
                  {totals.done} / {problems.length}
                </span>
              </div>
              <div className="stat-line">
                <span
                  className="stat-line__label"
                  title="通过次数 / 运行次数，分母是运行次数（含历史数据），不是做题数"
                >
                  通过率
                </span>
                <span className="stat-line__value">
                  {pctText(passRate.rate)}
                  {inconsistent ? (
                    <span className="badge stats-flag" title={inconsistentHint(totals)}>
                      历史数据不一致
                    </span>
                  ) : passRate.source === 'runs' ? (
                    <span className="stat-line__hint">
                      {totals.runPassed}/{totals.runs} 次
                    </span>
                  ) : passRate.source === 'attempts' ? (
                    <span className="stat-line__hint">
                      {Math.min(totals.passes, totals.attempts)}/{totals.attempts} 次
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="stat-line">
                <span className="stat-line__label">累计用时</span>
                <span className="stat-line__value">{formatDuration(totals.seconds)}</span>
              </div>
              <div className="stat-line">
                <span
                  className="stat-line__label"
                  title="展开「参考答案」的题数。定位是「先自己想 20 分钟」，所以这个数字值得看"
                >
                  本周看答案
                </span>
                <span className="stat-line__value">{revealedThisWeek} 次</span>
              </div>
              <div className="stat-line">
                <span className="stat-line__label">教程已读</span>
                <span className="stat-line__value">
                  {readDocs} / {tutorials.length}
                </span>
              </div>
            </div>
          </div>
          <p className="card__hint stats-caliber">
            {inconsistent
              ? `通过率 = 通过次数 / 运行次数（含历史数据）。存档里 passes 求和 ${totals.passes} > attempts ${totals.attempts}，是旧版本重复计数，本页以运行记录 ${totals.runPassed}/${totals.runs} 为准，超出部分已按 attempts 截断。`
              : '通过率 = 通过次数 / 运行次数（含历史数据），分母是运行次数，不是做题数；「只运行不判定」也算一次运行。'}
          </p>
        </Reveal>

        <Reveal as="section" className="card" index={1}>
          <div className="card__head">
            <div className="card__title">分级完成度</div>
          </div>
          <div className="card__body">
            {tiers.map(({ tier, total, done }) => (
              <div className="tier-row" key={tier}>
                <span className="tier-row__name">{tier}</span>
                <div className="tier-bar">
                  <span style={{ width: `${total && mounted ? (done / total) * 100 : 0}%` }} />
                </div>
                <span className="tier-row__value">
                  {done}/{total}
                </span>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal as="section" className="card" index={2}>
          <div className="card__head">
            <div className="card__title">难度分布</div>
          </div>
          <div className="card__body">
            {levels.map(({ level, total, done }) => (
              <div className="stat-line" key={level}>
                <span className="stat-line__label">
                  <LevelBadge level={level} />
                  <span className="stat-line__hint">{total} 道</span>
                </span>
                <span className="stat-line__value">
                  {done} / {total}
                </span>
              </div>
            ))}
            <div className="stat-line">
              <span className="stat-line__label">三遍法自评</span>
              <span className="stat-line__value">
                看懂 {ratings.read} · 默写 {ratings.recall} · 变形 {ratings.variant}
              </span>
            </div>
          </div>
        </Reveal>

        <Reveal as="section" className="card span-3" index={3}>
          <div className="card__head stats-topics__head">
            <div className="card__title">专题掌握度</div>
            <div className="topic-controls">
              <div className="topic-chips" role="group" aria-label="分母范围">
                <button
                  type="button"
                  className={cn('chip', scope === 'curated' && 'active')}
                  aria-pressed={scope === 'curated'}
                  onClick={() => setScope('curated')}
                  title="分母 = 精选 365（有精讲、构成学习路线的那批）"
                >
                  精选 {curated.length}
                </button>
                <button
                  type="button"
                  className={cn('chip', scope === 'all' && 'active')}
                  aria-pressed={scope === 'all'}
                  onClick={() => setScope('all')}
                  title="分母 = 全量题库，长尾题多，比例会被稀释"
                >
                  全量 {problems.length}
                </button>
              </div>
              <div className="topic-chips" role="group" aria-label="排序方式">
                <button
                  type="button"
                  className={cn('chip', sort === 'weak' && 'active')}
                  aria-pressed={sort === 'weak'}
                  onClick={() => setSort('weak')}
                  title="通过率从低到高，没有运行记录的排最后"
                >
                  按最弱
                </button>
                <button
                  type="button"
                  className={cn('chip', sort === 'total' && 'active')}
                  aria-pressed={sort === 'total'}
                  onClick={() => setSort('total')}
                  title="题量从多到少"
                >
                  按题量
                </button>
              </div>
            </div>
          </div>
          <div className="card__body">
            <p className="card__hint stats-caliber">
              分母 = {scope === 'curated' ? `精选 ${scopeTotal} 道` : `全量 ${scopeTotal} 道`}；点一行去题库筛「该专题 + 未开始」。
              通过率 = 通过次数 / 运行次数，均用时 = 累计用时 / 运行次数，到期 = 错题里到了复习间隔的。
              {topics.some((topic) => topic.inconsistent)
                ? '带 * 的通过率来自 passes 重复计数的旧存档，已按运行记录重算。'
                : null}
            </p>
            <div className="topic-table">
              <div className="topic-head" aria-hidden="true">
                <span>专题</span>
                <span>掌握</span>
                <span>通过率</span>
                <span>均用时</span>
                <span>到期</span>
                <span>错题</span>
              </div>
              {shownTopics.map((topic) => {
                const meta = topicMeta(topic.name)
                const doneRatio =
                  topic.stats.total > 0 ? (topic.stats.done / topic.stats.total) * 100 : 0
                return (
                  <Link
                    key={topic.name}
                    to={`/problems?category=${encodeURIComponent(topic.name)}&status=todo`}
                    className="topic-row"
                    title={`${meta.stage} · ${meta.note}\n点击去题库筛「${topic.name} · 未开始」`}
                  >
                    <span className="topic-row__name">{topic.name}</span>
                    <span className="topic-row__progress">
                      <span className="topic-row__bar" aria-hidden="true">
                        <span style={{ width: `${mounted ? doneRatio : 0}%` }} />
                      </span>
                      <b className="topic-row__num">
                        {topic.stats.done}/{topic.stats.total}
                      </b>
                    </span>
                    <span
                      className={cn('topic-row__value', topic.rate === null && 'topic-row__value--dim')}
                      data-flag={topic.inconsistent ? 'inconsistent' : undefined}
                      title={
                        topic.inconsistent
                          ? `存档 passes ${topic.stats.passes} > attempts ${topic.stats.attempts}（历史数据重复计数，已截断）；本格按运行记录 ${topic.stats.runPassed}/${topic.stats.runs} 计算`
                          : topic.rateSource === 'runs'
                            ? `${topic.stats.runPassed}/${topic.stats.runs} 次运行通过`
                            : topic.rateSource === 'attempts'
                              ? `${Math.min(topic.stats.passes, topic.stats.attempts)}/${topic.stats.attempts} 次运行通过（无逐次记录）`
                              : '还没有运行记录'
                      }
                    >
                      {pctText(topic.rate)}
                      {topic.inconsistent ? <span aria-hidden="true">*</span> : null}
                    </span>
                    <span
                      className={cn(
                        'topic-row__value',
                        topic.avgSec === null && 'topic-row__value--dim',
                      )}
                      title={
                        topic.avgSec === null
                          ? '还没有运行记录'
                          : `累计 ${formatDuration(topic.stats.seconds)} / ${topic.stats.runs || topic.stats.attempts} 次运行`
                      }
                    >
                      {topic.avgSec === null ? '—' : formatDuration(Math.round(topic.avgSec))}
                    </span>
                    <span
                      className="topic-row__value"
                      data-alert={topic.stats.due > 0}
                      title={`${topic.stats.due} 道错题到了复习间隔`}
                    >
                      {topic.stats.due}
                    </span>
                    <span
                      className="topic-row__value"
                      data-alert={topic.stats.wrong > 0}
                      title={`${topic.stats.wrong} 道错题`}
                    >
                      {topic.stats.wrong}
                    </span>
                  </Link>
                )
              })}
            </div>
            {sortedTopics.length > 12 ? (
              <button
                type="button"
                className="btn btn--sm btn--ghost topic-more"
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? '只看前 12 个' : `展开全部 ${sortedTopics.length} 个专题`}
              </button>
            ) : null}
          </div>
        </Reveal>

        <Reveal as="section" className="card" index={4}>
          <div className="card__head">
            <div className="card__title">最近 14 天</div>
          </div>
          <div className="card__body">
            {last14.every((day) => day.runs === 0) ? (
              <p className="card__hint">
                还没有运行记录，
                <Link to="/problems" className="card__link">
                  去题库做一题
                </Link>
                就会点亮。
              </p>
            ) : null}
            <div className="mini-bars">
              {last14.map((day) => (
                <span
                  key={day.key}
                  data-has={day.runs > 0}
                  style={{ height: `${mounted ? Math.max(4, (day.runs / maxRuns) * 100) : 0}%` }}
                  title={`${day.label} · ${day.runs} 次运行 · 完成 ${day.solved} 题`}
                />
              ))}
            </div>
            <div className="mini-bars__axis">
              <span>{last14[0]?.label}</span>
              <span>{last14[last14.length - 1]?.label}</span>
            </div>
          </div>
        </Reveal>

        <Reveal as="section" className="card span-3" index={5}>
          <div className="card__head">
            <div className="card__title">学习热力</div>
            <span className="card__note">近 16 周 · 颜色越深运行越多</span>
          </div>
          <div className="card__body">
            <Heatmap daily={data.daily} weeks={16} />
          </div>
        </Reveal>
      </div>
    </div>
  )
}

/** 「历史数据不一致」徽章的说明：把两个数都写出来，用户能自己复核 */
function inconsistentHint(stats: ScopeStats): string {
  return `存档里 passes 求和 ${stats.passes} > attempts ${stats.attempts}：旧版本重复计数。本页以运行记录 ${stats.runPassed}/${stats.runs} 为准，超出部分按 attempts 截断。`
}
