import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, CheckCircle2, FileText, Terminal } from 'lucide-react'
import {
  loadHuaweiMarks,
  loadHuaweiScroll,
  saveHuaweiScroll,
  summarizeHuaweiMarks,
  useHuaweiData,
} from '../lib/huawei-real'
import type { HuaweiMarkKey, HuaweiProblem } from '../lib/huawei-real'
import '../styles/huawei.css'

const DIFF_TONE: Record<string, string> = {
  简单: 'easy',
  中等: 'medium',
  困难: 'hard',
}

const MARK_ITEMS: { key: HuaweiMarkKey; label: string }[] = [
  { key: 'understood', label: '看懂了' },
  { key: 'ran', label: '跑通了' },
  { key: 'solo', label: '自主实现' },
]

export function HuaweiReal() {
  const { data, loading } = useHuaweiData()

  // 从做题页返回时回到原来的滚动位置（和题库一样）。
  // App 在路由切换时会把 .main 滚回顶部，所以这里等列表渲染完再「短重试」恢复。
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!loading && data) setReady(true)
  }, [loading, data])

  useEffect(() => {
    if (!ready) return
    const main = document.querySelector<HTMLElement>('.main')
    if (!main) return
    const target = loadHuaweiScroll()
    let attempts = 0
    let timer = 0
    let raf = 0
    const apply = () => {
      const el = document.querySelector<HTMLElement>('.main')
      if (!el) return
      const max = el.scrollHeight - el.clientHeight
      if (max <= 0 && attempts < 12) {
        attempts += 1
        timer = window.setTimeout(apply, 60)
        return
      }
      const want = Math.min(Math.max(target, 0), Math.max(max, 0))
      const previous = el.style.scrollBehavior
      el.style.scrollBehavior = 'auto'
      el.scrollTop = want
      el.style.scrollBehavior = previous
      if (Math.abs(el.scrollTop - want) > 2 && attempts < 12) {
        attempts += 1
        timer = window.setTimeout(apply, 80)
      }
    }
    if (target > 0) apply()

    const onScroll = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        saveHuaweiScroll(main.scrollTop)
      })
    }
    main.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.clearTimeout(timer)
      main.removeEventListener('scroll', onScroll)
      if (raf) window.cancelAnimationFrame(raf)
      // 离开时记下当前位置；如果此刻已被滚回顶部（max 为 0），就别覆盖旧值
      if (main.scrollHeight - main.clientHeight > 0) {
        if (main.scrollTop > 0 || target === 0) saveHuaweiScroll(main.scrollTop)
      }
    }
  }, [ready])

  if (loading) {
    return (
      <div className="page hw-page">
        <div className="hw-loading">正在载入华为真题…</div>
      </div>
    )
  }
  if (!data) {
    return (
      <div className="page hw-page">
        <div className="hw-loading">
          没有找到华为真题数据。请先运行 <code>python tools/build_huawei_real.py</code>。
        </div>
      </div>
    )
  }

  const byExam = new Map<string, HuaweiProblem[]>()
  for (const p of data.problems) {
    const list = byExam.get(p.examId) ?? []
    list.push(p)
    byExam.set(p.examId, list)
  }

  const groups = data.exams
    .map((exam) => {
      const list = byExam.get(exam.id) ?? []
      return { exam, list, summary: summarizeHuaweiMarks(list.map((p) => p.id)) }
    })
    .filter((g) => g.list.length > 0)

  // 整场考试每一题都「自主实现」的 → 标记「全部自主实现」，并挪到列表最后
  const active = groups.filter((g) => !g.summary.allSolo)
  const finished = groups.filter((g) => g.summary.allSolo)

  const renderExam = (group: (typeof groups)[number]) => {
    const { exam, list, summary } = group
    return (
      <section key={exam.id} className={`hw-exam${summary.allSolo ? ' hw-exam--done' : ''}`}>
        <div className="hw-exam__head">
          <h2 className="hw-exam__title">{exam.title}</h2>
          <span className="hw-pill">{exam.position}</span>
          <span className="hw-exam__date">{exam.date}</span>
          <span className="hw-exam__count">{list.length} 题</span>
          {summary.allSolo ? (
            <span className="hw-all-solo">
              <CheckCircle2 size={13} /> 全部自主实现
            </span>
          ) : summary.understood + summary.ran + summary.solo > 0 ? (
            <span className="hw-exam__progress">
              看懂 {summary.understood}/{summary.total} · 跑通 {summary.ran}/{summary.total} · 自主{' '}
              {summary.solo}/{summary.total}
            </span>
          ) : null}
        </div>
        {exam.subtitle || exam.source ? (
          <div className="hw-exam__sub">
            {exam.subtitle}
            {exam.source ? <span className="hw-exam__src"> · 来源：{exam.source}</span> : null}
          </div>
        ) : null}

        <div className="hw-grid">
          {list.map((p) => {
            const marks = loadHuaweiMarks(p.id)
            return (
              <Link
                key={p.id}
                to={`/huawei/${p.id}`}
                className={`hw-card${marks.solo ? ' hw-card--solo' : ''}`}
              >
                <div className="hw-card__top">
                  <span className="hw-card__no">{p.no}</span>
                  <span className={`hw-diff hw-diff--${DIFF_TONE[p.difficulty] ?? 'medium'}`}>
                    {p.difficulty}
                  </span>
                </div>
                <h3 className="hw-card__title">{p.title}</h3>
                <div className="hw-card__tags">
                  {p.tags.map((tag) => (
                    <span key={tag} className="hw-tag">
                      {tag}
                    </span>
                  ))}
                </div>
                <div className="hw-card__marks">
                  {MARK_ITEMS.map((item) => (
                    <span
                      key={item.key}
                      className={`hw-mark-chip${marks[item.key] ? ' is-on' : ''}`}
                      title={marks[item.key] ? `已标记：${item.label}` : `未标记：${item.label}`}
                    >
                      {marks[item.key] ? <Check size={11} /> : null}
                      {item.label}
                    </span>
                  ))}
                </div>
                <div className="hw-card__meta">
                  {p.score ? <span>{p.score} 分</span> : null}
                  <span>
                    <FileText size={12} /> {p.examples.length} 组样例
                  </span>
                  <span>
                    <Terminal size={12} /> ACM
                  </span>
                  <span className="hw-card__go">
                    去做题 <ArrowRight size={12} />
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <div className="page hw-page">
      <header className="page-head hw-head">
        <div>
          <h1>华为真题</h1>
          <p>
            真实机考原题（来自华为机考截图与题面汇总）。<b>ACM 模式</b>：标准输入输出，
            编辑器<b>从空白开始</b>——没有函数签名，也没有任何初始化代码。
          </p>
        </div>
        <div className="hw-head__stats">
          <span>
            <b>{data.problems.length}</b> 道题
          </span>
          <span>
            <b>{data.exams.length}</b> 场机考
          </span>
        </div>
      </header>

      <div className="hw-tips">
        <Terminal size={15} />
        <span>
          每道题都配了 Python 参考解和思路。做题时先在右侧空白编辑器里自己写（<code>input()</code> /{' '}
          <code>print()</code>），跑通样例后再看参考答案。每道题可以点三个标记：<b>看懂了</b> →{' '}
          <b>跑通了</b> → <b>自主实现</b>；一场考试全部自主实现后，会标「全部自主实现」并挪到列表最后。
        </span>
      </div>

      {active.map(renderExam)}

      {finished.length ? (
        <>
          <div className="hw-exam-divider">
            <CheckCircle2 size={14} /> 已全部自主实现 · {finished.length} 场
          </div>
          {finished.map(renderExam)}
        </>
      ) : null}
    </div>
  )
}
