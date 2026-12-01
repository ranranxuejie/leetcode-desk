import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Check, Clock, RotateCcw, SkipForward, X } from 'lucide-react'
import { useData } from '../lib/data'
import { useProgress } from '../lib/progress'
import { useToast } from '../lib/toast'
import { Odometer, Reveal, Tabs } from '../lib/motion'
import { LevelBadge, TierBadge } from '../components/ui'
import {
  isDue,
  nextReviewAt,
  relativeDay,
} from '../lib/utils'
import '../styles/review-session.css'

/**
 * 复习会话：把「14 道到期」变成一个能连续做完的队列。
 *
 * 为什么要有它（画像实测）：
 * - 熟练者：点「开始复习」只跳到第一道题，回列表后从顶部重新找，14 道全靠自己数；
 * - 回归者：断更 50 天后 12 道到期，想「先挑 3 道」也做不到；
 * - 两人都要求：有进度（3/14）、能跳过、通过后知道下次什么时候再来。
 *
 * 队列本身存在 sessionStorage：从题目页返回时现场还在，关掉标签页就清空
 * （它是一次「这一轮」的临时状态，不该写进学习存档 lc.progress.v1）。
 */
const SESSION_KEY = 'lc.review.session'

interface SessionState {
  list: string[]
  index: number
  pass: number
  fail: number
  /** 「完全忘了」单独计数：它和「没过」的间隔不同（6 小时 vs 明天），汇总里要分开 */
  again: number
  skip: string[]
}

function readSession(): SessionState | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SessionState
    if (!Array.isArray(parsed.list) || typeof parsed.index !== 'number') return null
    return {
      list: parsed.list.filter((no): no is string => typeof no === 'string'),
      index: Math.max(0, Math.min(parsed.index, parsed.list.length)),
      pass: Number(parsed.pass) || 0,
      fail: Number(parsed.fail) || 0,
      again: Number(parsed.again) || 0,
      skip: Array.isArray(parsed.skip) ? parsed.skip : [],
    }
  } catch {
    return null
  }
}

function writeSession(state: SessionState | null) {
  try {
    if (!state) sessionStorage.removeItem(SESSION_KEY)
    else sessionStorage.setItem(SESSION_KEY, JSON.stringify(state))
  } catch {
    // 隐私模式 / 配额满：队列退化成「这一页内有效」，不影响复习本身
  }
}

export function Review() {
  const { problems } = useData()
  const { data, recordReview } = useProgress()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState<'due' | 'all'>('due')
  const [session, setSession] = useState<SessionState | null>(() => readSession())
  /**
   * 「看错题列表」：会话进行中想回列表看看分布时用 `?list=1`，
   * 队列不销毁（回到列表顶部会提示「未完成的会话 3/14 · 继续」）。
   * 以前点侧栏「错题本」像被吞了一样，因为 /review 永远先渲染会话。
   */
  const [forceList, setForceList] = useState(() => params.get('list') === '1')
  const autoStarted = useRef(false)

  const wrong = useMemo(
    () => problems.filter((p) => data.problems[p.no]?.wrong),
    [problems, data.problems],
  )
  const due = useMemo(
    () =>
      wrong
        .filter((p) => isDue(data.problems[p.no]))
        .sort(
          (a, b) =>
            (nextReviewAt(data.problems[a.no]) ?? 0) -
            (nextReviewAt(data.problems[b.no]) ?? 0),
        ),
    [wrong, data.problems],
  )
  const list = tab === 'due' ? due : wrong

  const startSession = (nos: string[]) => {
    if (!nos.length) {
      toast('今天没有到期的错题', 'default')
      return
    }
    const next: SessionState = { list: nos, index: 0, pass: 0, fail: 0, again: 0, skip: [] }
    writeSession(next)
    setSession(next)
    setForceList(false)
  }

  // 今日页的「开始复习 N 道」带 ?start=1 进来：直接开队列，不用再点一次
  useEffect(() => {
    if (autoStarted.current) return
    autoStarted.current = true
    if (params.get('start') !== '1') return
    if (readSession()) {
      setParams({}, { replace: true })
      return
    }
    if (due.length) {
      startSession(due.map((p) => p.no))
      setParams({}, { replace: true })
    }
  }, [due, params, setParams])

  const advance = (patch: Partial<SessionState>) => {
    if (!session) return
    const next: SessionState = { ...session, ...patch, index: session.index + 1 }
    writeSession(next)
    setSession(next)
  }

  const finish = (verdict: 'pass' | 'fail' | 'again', no: string) => {
    if (!session) return
    if (verdict === 'pass') {
      recordReview(no, 'pass')
      toast('已通过 · 移出错题本', 'success')
      advance({ pass: session.pass + 1 })
      return
    }
    if (verdict === 'again') {
      // 「完全忘了」：不按 1 天，而是 6 小时后再来 —— 间隔由 utils.reviewIntervalDays 读 again 标记
      recordReview(no, 'fail', true)
      toast('记下了 · 6 小时后再来一次', 'default')
      advance({ again: session.again + 1 })
      return
    }
    recordReview(no, 'fail')
    toast('继续留在错题本 · 明天再见', 'default')
    advance({ fail: session.fail + 1 })
  }

  const skip = () => {
    if (!session) return
    const current = session.list[session.index]
    advance({ skip: current ? [...session.skip, current] : session.skip })
  }

  const exitSession = () => {
    writeSession(null)
    setSession(null)
  }

  const handleReview = (no: string, result: 'pass' | 'fail') => {
    recordReview(no, result)
    toast(
      result === 'pass' ? '已通过，移出错题本' : '继续留在错题本，明天再见',
      result === 'pass' ? 'success' : 'default',
    )
  }

  // ---------- 会话进行中：一屏只做一道 ----------
  if (session && !forceList) {
    const total = session.list.length
    const done = session.pass + session.fail + session.again
    const currentNo = session.list[session.index]
    const current = currentNo ? problems.find((p) => p.no === currentNo) : undefined
    const finished = session.index >= total

    if (finished) {
      return (
        <div className="page">
          <div className="page-head">
            <div>
              <h1>这一轮复习完了</h1>
              <p>
                共 {total} 道：通过 {session.pass} 道 · 没过 {session.fail} 道
                {session.again ? ` · 完全忘了 ${session.again} 道` : ''}
                {session.skip.length ? ` · 跳过 ${session.skip.length} 道` : ''}。
              </p>
            </div>
          </div>
          <div className="review-done">
            <div className="review-done__grid">
              <div className="review-done__cell">
                <span className="review-done__num is-success">{session.pass}</span>
                <span className="review-done__label">独立做对，移出错题本</span>
              </div>
              <div className="review-done__cell">
                <span className="review-done__num is-danger">{session.fail}</span>
                <span className="review-done__label">还不会，明天再见</span>
              </div>
              {session.again ? (
                <div className="review-done__cell">
                  <span className="review-done__num is-danger">{session.again}</span>
                  <span className="review-done__label">完全忘了，6 小时后再考一次</span>
                </div>
              ) : null}
              <div className="review-done__cell">
                <span className="review-done__num">{session.skip.length}</span>
                <span className="review-done__label">跳过，留到下一轮</span>
              </div>
            </div>
            <div className="review-done__actions">
              <button className="btn btn--primary" onClick={exitSession}>
                <Check /> 回到错题本
              </button>
              <Link className="btn" to="/">
                回今日
              </Link>
              <Link className="btn" to="/problems?scope=curated&status=todo">
                去刷下一道新题 <ArrowRight />
              </Link>
            </div>
          </div>
        </div>
      )
    }

    const state = currentNo ? data.problems[currentNo] : undefined
    const nextAt = state ? nextReviewAt(state) : null
    return (
      <div className="page">
        <div className="page-head">
          <div>
            <h1>
              第 {session.index + 1} 道 <span className="review-session__of">/ {total}</span>
            </h1>
            <p>先自己重做一遍，再回来点「通过 / 没过」。不用回列表找下一道。</p>
          </div>
          <div className="page-head__side">
            <button
              className="btn btn--sm"
              onClick={() => {
                setForceList(true)
                setParams({ list: '1' }, { replace: true })
              }}
              title="不结束会话，回列表看看错题分布"
            >
              看错题列表
            </button>
            <button className="btn btn--sm" onClick={exitSession}>
              退出复习
            </button>
          </div>
        </div>

        <div className="review-session__bar" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
        </div>

        <div className="review-session__card card">
          <div className="review-session__main">
            <div className="review-session__title">
              {current ? (
                <Link to={`/problems/${current.no}`}>{current.title}</Link>
              ) : (
                <span>这道题已经不在题库里了</span>
              )}
            </div>
            <div className="review-session__meta">
              <span className="mono">No.{currentNo}</span>
              {current ? <LevelBadge level={current.level} /> : null}
              {current ? <TierBadge tier={current.tier} /> : null}
              <span>·</span>
              <span>复习 {state?.reviews.length ?? 0} 次</span>
              {state?.reviews.length ? (
                <>
                  <span>·</span>
                  <span>上次 {relativeDay(state.reviews[state.reviews.length - 1].at)}</span>
                </>
              ) : null}
              {nextAt && nextAt > Date.now() ? (
                <span className="dim">· 下次 {new Date(nextAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              ) : null}
            </div>
            {state?.note ? <div className="review-session__note">{state.note}</div> : null}
          </div>

          <div className="review-session__actions">
            <button
              className="btn btn--primary"
              onClick={() => current && navigate(`/problems/${current.no}`)}
            >
              <RotateCcw /> 重做这道题
            </button>
            <button className="btn review-card__pass" onClick={() => current && finish('pass', current.no)}>
              <Check /> 通过
            </button>
            <button className="btn" onClick={() => current && finish('fail', current.no)}>
              <X /> 没过
            </button>
            <button
              className="btn"
              onClick={() => current && finish('again', current.no)}
              title="完全忘了：6 小时后再考你一次"
            >
              <Clock /> 完全忘了
            </button>
            <button className="btn" onClick={skip} title="这一轮先放过，下一轮再来">
              <SkipForward /> 跳过
            </button>
          </div>
        </div>

        <p className="review-session__hint">
          通过 = 独立写出来了（移出错题本）；没过 = 明天再来；完全忘了 = 6 小时后再考你一次；跳过 = 这一轮不算。
        </p>
      </div>
    )
  }

  // ---------- 列表 ----------
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>错题本</h1>
          <p>
            {wrong.length} 道错题 · {due.length} 道今天该复习。记错的题当天就能重做，
            复习过一次后按 1 / 3 / 7 / 15 / 30 天再到期，独立写对就移出错题本。
          </p>
        </div>
        <div className="page-head__side">
          <button
            className="btn btn--primary"
            disabled={due.length === 0}
            onClick={() => startSession(due.map((p) => p.no))}
          >
            <RotateCcw /> 开始复习 {due.length ? `${due.length} 道` : ''}
          </button>
        </div>
      </div>

      {/* 会话没做完、用户又回列表看分布：给一条「继续」的入口，队列不销毁 */}
      {session && forceList && session.index < session.list.length ? (
        <div className="review-resume">
          <span className="review-resume__text">
            有一轮复习没做完：
            {session.pass + session.fail + session.again} / {session.list.length}
          </span>
          <button
            className="btn btn--sm btn--primary"
            onClick={() => {
              setForceList(false)
              setParams({}, { replace: true })
            }}
          >
            继续复习 <ArrowRight />
          </button>
        </div>
      ) : null}

      <div className="review-tabs">
        <Tabs
          items={[
            { key: 'due', label: '待复习', count: due.length },
            { key: 'all', label: '全部错题', count: wrong.length },
          ]}
          value={tab}
          onChange={(key) => setTab(key as 'due' | 'all')}
        />
      </div>

      <div className="review-grid">
        <section className="card">
          <div className="card__head">
            <div className="card__title">{tab === 'due' ? '今天该复习' : '所有错题'}</div>
            <span className="card__note">
              <Odometer value={list.length} /> 道
            </span>
          </div>
          {list.length === 0 ? (
            <div className="empty empty--compact">
              <div className="empty__mark">净</div>
              <h2>{tab === 'due' ? '今天没有到期的错题' : '错题本是空的'}</h2>
              <p>
                {tab === 'due'
                  ? '可以去做新题，或者提前复习下面的全部错题。'
                  : '在题目页点「记为错题」，它就会出现在这里。'}
              </p>
              <Link className="btn btn--sm empty__cta" to="/problems">
                去题库
              </Link>
            </div>
          ) : (
            list.map((problem, index) => {
              const state = data.problems[problem.no]
              const nextAt = nextReviewAt(state)
              return (
                <Reveal className="review-card" key={problem.no} index={Math.min(index, 8)}>
                  <div className="review-card__main">
                    <Link to={`/problems/${problem.no}`} className="review-card__title">
                      {problem.title}
                    </Link>
                    <div className="review-card__meta">
                      <span className="mono">No.{problem.no}</span>
                      <LevelBadge level={problem.level} />
                      <TierBadge tier={problem.tier} />
                      <span>·</span>
                      <span>复习 {state.reviews.length} 次</span>
                      {state.reviews.length ? (
                        <>
                          <span>·</span>
                          <span>上次 {relativeDay(state.reviews[state.reviews.length - 1].at)}</span>
                        </>
                      ) : null}
                      {nextAt && nextAt > Date.now() ? (
                        <span className="dim">
                          下次 {new Date(nextAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      ) : null}
                    </div>
                    {state.note ? <div className="review-card__note">{state.note}</div> : null}
                  </div>
                  <div className="review-card__actions">
                    <button
                      className="btn btn--sm"
                      onClick={() => navigate(`/problems/${problem.no}`)}
                      title="打开题目重做"
                    >
                      重做
                    </button>
                    <button
                      className="btn btn--sm review-card__pass"
                      onClick={() => handleReview(problem.no, 'pass')}
                      title="这次独立做出来了"
                    >
                      通过
                    </button>
                    <button
                      className="btn btn--sm"
                      onClick={() => handleReview(problem.no, 'fail')}
                      title="还是没做出来"
                    >
                      没过
                    </button>
                  </div>
                </Reveal>
              )
            })
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="card__head">
              <div className="card__title">复习节奏</div>
            </div>
            <div className="card__body">
              <p className="card__hint card__hint--body">
                做错的题不是看一遍答案就算完。当天重做，次日不看答案默写，独立写完再点「通过」。
              </p>
              <div className="stat-list">
                <div className="stat-line">
                  <span className="stat-line__label">
                    当天
                  </span>
                  <span className="stat-line__value">重做一遍</span>
                </div>
                <div className="stat-line">
                  <span className="stat-line__label">
                    次日
                  </span>
                  <span className="stat-line__value">不看答案默写</span>
                </div>
                <div className="stat-line">
                  <span className="stat-line__label">
                    之后
                  </span>
                  <span className="stat-line__value">3 / 7 / 15 / 30 天</span>
                </div>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card__head">
              <div className="card__title">错题分布</div>
            </div>
            <div className="card__body">
              {wrong.length ? (
                Object.entries(
                  wrong.reduce<Record<string, number>>((acc, p) => {
                    acc[p.category] = (acc[p.category] ?? 0) + 1
                    return acc
                  }, {}),
                )
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 6)
                  .map(([category, count]) => (
                    <div className="stat-line" key={category}>
                      <span className="stat-line__label">{category}</span>
                      <span className="stat-line__value">{count} 道</span>
                    </div>
                  ))
              ) : (
                <p className="card__hint">还没有错题记录。</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
