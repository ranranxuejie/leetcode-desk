import type { Level, Problem, TestCase } from './types'

export type ExamIoMode = 'core' | 'acm'
export type ExamPresetId =
  | 'huawei-od'
  | 'interview-45'
  | 'interview-90'
  | 'random-sprint'
  | 'full-book'
export type ExamPoolId = 'curated' | 'hot100' | 'top150' | 'huawei' | 'wrong' | 'all'
export type ExamOrder = 'random' | 'sequential'
export type ExamScope = 'random' | 'full'
export type ExamProblemStatus = 'unseen' | 'attempted' | 'passed'

export interface ExamProblemRecord {
  code: string
  cases: TestCase[]
  status: ExamProblemStatus
  flagged: boolean
  attempts: number
  timeSpentSec: number
  lastRunPassed: boolean | null
}

export interface ExamBook {
  id: string
  name: string
  mode: ExamPresetId
  ioMode: ExamIoMode
  pool: ExamPoolId
  scope: ExamScope
  order: ExamOrder
  levels: Level[]
  timeLimitMin: number | null
  createdAt: number
  updatedAt: number
  startedAt: number
  finishedAt: number | null
  elapsedSec: number
  currentIndex: number
  problemNos: string[]
  records: Record<string, ExamProblemRecord>
}

export interface ExamPreset {
  id: ExamPresetId
  title: string
  summary: string
  ioMode: ExamIoMode
  pool: ExamPoolId
  scope: ExamScope
  order: ExamOrder
  levels: Level[]
  count: number
  timeLimitMin: number | null
  quota?: Partial<Record<Level, number>>
}

export interface ExamPoolMeta {
  id: ExamPoolId
  label: string
  description: string
}

export const EXAM_PRESETS: ExamPreset[] = [
  {
    id: 'huawei-od',
    title: '华为机考模拟',
    summary: '3 题（1 简 + 1 中 + 1 难） · 150 分钟 · ACM 标准输入输出',
    ioMode: 'acm',
    pool: 'huawei',
    scope: 'random',
    order: 'sequential',
    levels: ['Easy', 'Medium', 'Hard'],
    count: 3,
    timeLimitMin: 150,
    quota: { Easy: 1, Medium: 1, Hard: 1 },
  },
  {
    id: 'interview-45',
    title: '单题面试模拟',
    summary: '1 题中等手撕 · 45 分钟 · 核心代码模式',
    ioMode: 'core',
    pool: 'hot100',
    scope: 'random',
    order: 'random',
    levels: ['Medium'],
    count: 1,
    timeLimitMin: 45,
  },
  {
    id: 'interview-90',
    title: '双题面试模拟',
    summary: '2 题（1 中 + 1 难） · 90 分钟 · 连续高压手撕',
    ioMode: 'core',
    pool: 'curated',
    scope: 'random',
    order: 'sequential',
    levels: ['Medium', 'Hard'],
    count: 2,
    timeLimitMin: 90,
    quota: { Medium: 1, Hard: 1 },
  },
  {
    id: 'random-sprint',
    title: '随机抽题自测',
    summary: '5 题随机组合 · 60 分钟 · 不看解析独立盲写',
    ioMode: 'core',
    pool: 'curated',
    scope: 'random',
    order: 'random',
    levels: ['Easy', 'Medium', 'Hard'],
    count: 5,
    timeLimitMin: 60,
  },
  {
    id: 'full-book',
    title: '全量重刷考试本',
    summary: '整本无痕迹重刷 · 不限时 · 顺序或乱序断点续考',
    ioMode: 'core',
    pool: 'hot100',
    scope: 'full',
    order: 'sequential',
    levels: ['Easy', 'Medium', 'Hard'],
    count: 100,
    timeLimitMin: null,
  },
]
export const EXAM_POOLS: ExamPoolMeta[] = [
  { id: 'curated', label: '精选 365', description: '学习路线高频核心题库' },
  { id: 'hot100', label: 'Hot 100', description: 'LeetCode 面试热题 100' },
  { id: 'top150', label: '经典 150', description: '面试经典 150 题' },
  { id: 'huawei', label: '华为高频', description: '华为机考与面经高频题' },
  { id: 'wrong', label: '错题本重考', description: '当前错题本里的所有待攻克题目' },
  { id: 'all', label: '全量有题面题库', description: '所有含本地题面与示例的公开题' },
]

export function filterPoolProblems(
  problems: Problem[],
  pool: ExamPoolId,
  levels: Level[],
  wrongNos: Set<string> = new Set(),
): Problem[] {
  const allowedLevels = new Set<Level>(levels.length ? levels : ['Easy', 'Medium', 'Hard'])
  return problems.filter((p) => {
    if (p.paid || !p.hasStatement) return false
    if (!allowedLevels.has(p.level)) return false
    switch (pool) {
      case 'curated':
        return p.curated
      case 'hot100':
        return p.hot100
      case 'top150':
        return p.inTop150
      case 'huawei':
        return p.inHuaweiList || (p.huaweiFreq ?? 0) > 0
      case 'wrong':
        return wrongNos.has(p.no)
      case 'all':
        return true
    }
  })
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const copy = items.slice()
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy
}

export interface PickExamOptions {
  pool: ExamPoolId
  scope: ExamScope
  order: ExamOrder
  levels: Level[]
  count: number
  quota?: Partial<Record<Level, number>>
  wrongNos?: Set<string>
  rng?: () => number
}

export function pickExamProblems(problems: Problem[], options: PickExamOptions): Problem[] {
  const rng = options.rng ?? Math.random
  const candidates = filterPoolProblems(problems, options.pool, options.levels, options.wrongNos)
  if (!candidates.length) return []

  if (options.scope === 'full') {
    return options.order === 'random' ? shuffleWithRng(candidates, rng) : candidates.slice()
  }

  const targetCount = Math.max(1, Math.min(options.count, candidates.length))

  if (options.quota) {
    const picked: Problem[] = []
    const used = new Set<string>()
    const levelsOrder: Level[] = ['Easy', 'Medium', 'Hard']
    for (const lvl of levelsOrder) {
      const want = options.quota[lvl] ?? 0
      if (want <= 0) continue
      const bucket = shuffleWithRng(
        candidates.filter((p) => p.level === lvl && !used.has(p.no)),
        rng,
      ).slice(0, want)
      for (const item of bucket) {
        picked.push(item)
        used.add(item.no)
      }
    }
    if (picked.length < targetCount) {
      const rest = shuffleWithRng(
        candidates.filter((p) => !used.has(p.no)),
        rng,
      )
      for (const item of rest) {
        if (picked.length >= targetCount) break
        picked.push(item)
        used.add(item.no)
      }
    }
    return options.order === 'random' ? shuffleWithRng(picked, rng) : picked
  }

  return shuffleWithRng(candidates, rng).slice(0, targetCount)
}
export interface CreateExamBookInput {
  name?: string
  mode: ExamPresetId
  ioMode: ExamIoMode
  pool: ExamPoolId
  scope: ExamScope
  order: ExamOrder
  levels: Level[]
  timeLimitMin: number | null
}

export function formatExamName(input: CreateExamBookInput, now = Date.now()): string {
  const custom = (input.name ?? '').trim()
  if (custom) return custom
  const poolLabel = EXAM_POOLS.find((item) => item.id === input.pool)?.label ?? input.pool
  const presetLabel = EXAM_PRESETS.find((item) => item.id === input.mode)?.title ?? '模拟测试'
  const date = new Date(now)
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${poolLabel} · ${presetLabel}（${mm}-${dd}）`
}

export function createExamBook(
  input: CreateExamBookInput,
  problemNos: string[],
  now = Date.now(),
): ExamBook {
  const id = `exam-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  return {
    id,
    name: formatExamName(input, now),
    mode: input.mode,
    ioMode: input.ioMode,
    pool: input.pool,
    scope: input.scope,
    order: input.order,
    levels: input.levels.length ? input.levels.slice() : ['Easy', 'Medium', 'Hard'],
    timeLimitMin: input.timeLimitMin,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    finishedAt: null,
    elapsedSec: 0,
    currentIndex: 0,
    problemNos: problemNos.slice(),
    records: {},
  }
}

export function resetExamBook(book: ExamBook, now = Date.now()): ExamBook {
  return {
    ...book,
    updatedAt: now,
    startedAt: now,
    finishedAt: null,
    elapsedSec: 0,
    currentIndex: 0,
    records: {},
  }
}

export interface ExamSummary {
  total: number
  passed: number
  attempted: number
  unseen: number
  flagged: number
  passRate: number
}

export function summarizeExam(book: ExamBook): ExamSummary {
  const total = book.problemNos.length
  let passed = 0
  let attempted = 0
  let flagged = 0
  for (const no of book.problemNos) {
    const rec = book.records[no]
    if (!rec) continue
    if (rec.status === 'passed') passed += 1
    else if (rec.status === 'attempted') attempted += 1
    if (rec.flagged) flagged += 1
  }
  const unseen = Math.max(0, total - passed - attempted)
  const answered = passed + attempted
  const passRate = total > 0 ? Math.round((passed / total) * 100) : 0
  return { total, passed, attempted: answered, unseen, flagged, passRate }
}
