import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  RotateCcw,
} from 'lucide-react'
import { useData } from '../lib/data'
import { EXAM_POOLS, EXAM_PRESETS, summarizeExam } from '../lib/exam-core'
import type { ExamBook } from '../lib/exam-core'
import { useProgress } from '../lib/progress'
import { useToast } from '../lib/toast'
import { formatClock } from '../lib/utils'
import { LevelBadge } from './ui'

export function ExamReport({
  book,
  onReset,
}: {
  book: ExamBook
  onReset: () => void
}) {
  const { byNo } = useData()
  const progress = useProgress()
  const { toast } = useToast()
  const [confirmReset, setConfirmReset] = useState(false)
  const [expandedCode, setExpandedCode] = useState<Record<string, boolean>>({})

  const summary = summarizeExam(book)
  const poolLabel = EXAM_POOLS.find((p) => p.id === book.pool)?.label ?? book.pool
  const presetLabel = EXAM_PRESETS.find((m) => m.id === book.mode)?.title ?? book.mode

  const unpassedNos = book.problemNos.filter(
    (no) => book.records[no]?.status !== 'passed',
  )
  const unaddedWrongNos = unpassedNos.filter((no) => !progress.stateOf(no).wrong)

  const addAllWrong = () => {
    if (!unpassedNos.length) {
      toast('本卷全部通过，没有需要加入错题本的题目', 'success')
      return
    }
    if (!unaddedWrongNos.length) {
      toast('未通过的题目都在错题本里了')
      return
    }
    for (const no of unaddedWrongNos) {
      progress.toggleWrong(no)
    }
    toast(`已将 ${unaddedWrongNos.length} 道未通过题加入错题本`, 'success')
  }

  return (
    <div className="exam-report-scroll">
      <div className="page exam-report">
        <div className="exam-report__top">
          <Link to="/exam" className="detail__back">
            <ArrowLeft /> 返回测试中心
          </Link>
          <span className="exam-badge" data-tone={book.ioMode === 'acm' ? 'accent' : 'neutral'}>
            {book.ioMode === 'acm' ? 'ACM 模式' : '核心代码'}
          </span>
          <span className="exam-badge" data-tone="neutral">
            {poolLabel} · {presetLabel}
          </span>
        </div>

        <header className="page-head exam-report__head">
          <div>
            <h1>{book.name}</h1>
            <p>
              已交卷 · 耗时 {formatClock(book.elapsedSec)} · 共 {summary.total} 题，通过{' '}
              <strong>{summary.passed}</strong> 题（{summary.passRate}%）
            </p>
          </div>
          <div className="exam-report__actions">
            {unpassedNos.length ? (
              <button type="button" className="btn btn--sm" onClick={addAllWrong}>
                将未通过题加入错题本
                {unaddedWrongNos.length ? `（${unaddedWrongNos.length}）` : ''}
              </button>
            ) : null}
            {confirmReset ? (
              <div className="exam-inline-confirm">
                <button
                  type="button"
                  className="btn btn--sm btn--danger"
                  onClick={() => {
                    setConfirmReset(false)
                    onReset()
                  }}
                >
                  确认清空并重考
                </button>
                <button
                  type="button"
                  className="btn btn--sm"
                  onClick={() => setConfirmReset(false)}
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw /> 清空重考
              </button>
            )}
          </div>
        </header>

        <section className="exam-report__stats" aria-label="成绩统计">
          <div className="exam-stat">
            <span className="exam-stat__label">通过率</span>
            <strong className="exam-stat__val">{summary.passRate}%</strong>
            <span className="exam-stat__sub">
              {summary.passed} / {summary.total} 题通过
            </span>
          </div>
          <div className="exam-stat">
            <span className="exam-stat__label">总用时</span>
            <strong className="exam-stat__val mono">{formatClock(book.elapsedSec)}</strong>
            <span className="exam-stat__sub">
              {book.timeLimitMin ? `限时 ${book.timeLimitMin} 分钟` : '不限时考试本'}
            </span>
          </div>
          <div className="exam-stat">
            <span className="exam-stat__label">作答覆盖</span>
            <strong className="exam-stat__val">
              {summary.attempted} / {summary.total}
            </strong>
            <span className="exam-stat__sub">
              {summary.unseen ? `${summary.unseen} 题未作答` : '全部题目已作答'}
            </span>
          </div>
          <div className="exam-stat">
            <span className="exam-stat__label">标记复核</span>
            <strong className="exam-stat__val">{summary.flagged}</strong>
            <span className="exam-stat__sub">交卷前标星题数</span>
          </div>
        </section>

        <section className="exam-report__section">
          <h2 className="section-title">逐题复盘</h2>
          <div className="exam-report__list">
            {book.problemNos.map((no, idx) => {
              const prob = byNo.get(no)
              const rec = book.records[no]
              const status = rec?.status ?? 'unseen'
              const inWrong = progress.stateOf(no).wrong
              const isOpen = Boolean(expandedCode[no])
              const statusLabel =
                status === 'passed' ? '通过' : status === 'attempted' ? '未通过' : '未作答'
              return (
                <div className="exam-report__item" key={no}>
                  <div className="exam-report__row">
                    <span className="exam-report__idx mono">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="exam-report__no mono">No.{no}</span>
                    <span className="exam-report__title">{prob?.title ?? `题目 ${no}`}</span>
                    {prob ? <LevelBadge level={prob.level} /> : null}
                    <span className="exam-status-pill" data-status={status}>
                      {status === 'passed' ? <Check /> : null}
                      {statusLabel}
                    </span>
                    <span className="exam-report__meta mono">
                      {rec?.attempts ?? 0} 次运行 · {formatClock(rec?.timeSpentSec ?? 0)}
                    </span>
                    <div className="exam-report__item-actions">
                      {rec?.code ? (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() =>
                            setExpandedCode((prev) => ({ ...prev, [no]: !prev[no] }))
                          }
                        >
                          {isOpen ? <ChevronDown /> : <ChevronRight />}
                          {isOpen ? '收起代码' : '查看提交'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => {
                          progress.toggleWrong(no)
                          toast(inWrong ? '已移出错题本' : '已加入错题本')
                        }}
                      >
                        {inWrong ? '已在错题本' : '加错题本'}
                      </button>
                      <Link className="btn btn--sm" to={`/problems/${no}`}>
                        <BookOpen /> 看解析
                      </Link>
                    </div>
                  </div>
                  {isOpen && rec?.code ? (
                    <pre className="exam-report__code">
                      <code>{rec.code}</code>
                    </pre>
                  ) : null}
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
