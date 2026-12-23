import { Link } from 'react-router-dom'
import { ArrowRight, CheckCircle2, FileText, Terminal } from 'lucide-react'
import { isHuaweiSolved, useHuaweiData } from '../lib/huawei-real'
import '../styles/huawei.css'

const DIFF_TONE: Record<string, string> = {
  简单: 'easy',
  中等: 'medium',
  困难: 'hard',
}

export function HuaweiReal() {
  const { data, loading } = useHuaweiData()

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

  const byExam = new Map<string, typeof data.problems>()
  for (const p of data.problems) {
    const list = byExam.get(p.examId) ?? []
    list.push(p)
    byExam.set(p.examId, list)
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
          <code>print()</code>），跑通样例后再看参考答案。
        </span>
      </div>

      {data.exams.map((exam) => {
        const list = byExam.get(exam.id) ?? []
        if (!list.length) return null
        return (
          <section key={exam.id} className="hw-exam">
            <div className="hw-exam__head">
              <h2 className="hw-exam__title">{exam.title}</h2>
              <span className="hw-pill">{exam.position}</span>
              <span className="hw-exam__date">{exam.date}</span>
              <span className="hw-exam__count">{list.length} 题</span>
            </div>
            {exam.subtitle || exam.source ? (
              <div className="hw-exam__sub">
                {exam.subtitle}
                {exam.source ? <span className="hw-exam__src"> · 来源：{exam.source}</span> : null}
              </div>
            ) : null}

            <div className="hw-grid">
              {list.map((p) => {
                const solved = isHuaweiSolved(p.id)
                return (
                  <Link key={p.id} to={`/huawei/${p.id}`} className="hw-card">
                    <div className="hw-card__top">
                      <span className="hw-card__no">{p.no}</span>
                      <span className={`hw-diff hw-diff--${DIFF_TONE[p.difficulty] ?? 'medium'}`}>
                        {p.difficulty}
                      </span>
                      {solved ? (
                        <span className="hw-card__solved" title="样例全部通过">
                          <CheckCircle2 size={13} /> 已通过
                        </span>
                      ) : null}
                    </div>
                    <h3 className="hw-card__title">{p.title}</h3>
                    <div className="hw-card__tags">
                      {p.tags.map((tag) => (
                        <span key={tag} className="hw-tag">
                          {tag}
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
      })}
    </div>
  )
}
