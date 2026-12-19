import type { ManualCounts, ManualOutcome } from '../lib/types'

const ITEMS: Array<{
  kind: ManualOutcome
  shortLabel: string
  fullLabel: string
  hint: string
}> = [
  {
    kind: 'failed',
    shortLabel: '未出',
    fullLabel: '未做出',
    hint: '没能做出来 · 左键 +1，右键 -1',
  },
  {
    kind: 'hinted',
    shortLabel: '思路',
    fullLabel: '看思路做出',
    hint: '看完大致思路后做出来 · 左键 +1，右键 -1',
  },
  {
    kind: 'solo',
    shortLabel: '自主',
    fullLabel: '完全自主',
    hint: '无任何提示完全自主做出 · 左键 +1，右键 -1',
  },
]

export function ManualCounter({
  no,
  counts,
  onBump,
  compact = false,
}: {
  no: string
  counts: ManualCounts
  onBump: (kind: ManualOutcome, delta: number) => void
  compact?: boolean
}) {
  const total = counts.failed + counts.hinted + counts.solo

  return (
    <div
      className={compact ? 'manual-counter manual-counter--compact' : 'manual-counter'}
      role="group"
      aria-label={`第 ${no} 题手动刷题次数记录`}
      onClick={(event) => event.stopPropagation()}
    >
      {!compact ? <span className="manual-counter__label">手动记录</span> : null}
      {ITEMS.map((item) => {
        const value = counts[item.kind]
        return (
          <button
            key={item.kind}
            type="button"
            className="manual-pill"
            data-kind={item.kind}
            data-nonzero={value > 0 ? 'true' : undefined}
            title={item.hint}
            aria-label={`${item.fullLabel} ${value} 次（左键 +1，右键 -1）`}
            onClick={(event) => {
              event.stopPropagation()
              onBump(item.kind, 1)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onBump(item.kind, -1)
            }}
          >
            <span className="manual-pill__name">
              {compact ? item.shortLabel : item.fullLabel}
            </span>
            <span className="manual-pill__val mono">{value}</span>
          </button>
        )
      })}
      {!compact ? (
        <span className="manual-counter__total mono" title="累计手动记录总次数">
          共 {total} 次 · 左键+1 右键-1
        </span>
      ) : null}
    </div>
  )
}
