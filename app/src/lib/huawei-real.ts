import { useEffect, useState } from 'react'

/**
 * 华为真题（真实机考题目）。
 *
 * 数据源：`data/huawei_real/problems.json` + `solutions/*.py`
 * → `tools/build_huawei_real.py` → `app/public/data/huawei-real.json`
 *
 * 这一版块跟 LeetCode 题库完全分开：题目是华为机考原题（ACM 标准输入输出），
 * 没有函数签名、没有初始代码，编辑器从空白开始。
 */

export interface HuaweiExample {
  stdin: string
  stdout: string
  explain?: string
}

export interface HuaweiSource {
  author?: string
  url?: string
  note?: string
}

export interface HuaweiProblem {
  id: string
  /** 展示用编号，例如 HW-1111-1 */
  no: string
  title: string
  examId: string
  difficulty: string
  tags: string[]
  score?: number
  /** Markdown 题面正文 */
  statement: string
  inputSpec: string[]
  outputSpec: string
  examples: HuaweiExample[]
  examplesNote?: string
  tests: HuaweiExample[]
  /** 思路（Markdown 文本） */
  idea: string
  complexity: string
  /** Python 参考解（ACM 版） */
  solution?: string
  source?: HuaweiSource
}

export interface HuaweiExam {
  id: string
  title: string
  subtitle?: string
  date: string
  position: string
  source?: string
}

export interface HuaweiData {
  version: number
  generatedAt: string
  exams: HuaweiExam[]
  problems: HuaweiProblem[]
}

let dataTask: Promise<HuaweiData | null> | null = null

export function loadHuaweiData(): Promise<HuaweiData | null> {
  if (!dataTask) {
    const base = import.meta.env.BASE_URL || '/'
    dataTask = fetch(`${base}data/huawei-real.json`, { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<HuaweiData>) : null))
      .catch(() => null)
  }
  return dataTask
}

export function useHuaweiData(): { data: HuaweiData | null; loading: boolean } {
  const [data, setData] = useState<HuaweiData | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let alive = true
    void loadHuaweiData().then((result) => {
      if (!alive) return
      setData(result)
      setLoading(false)
    })
    return () => {
      alive = false
    }
  }, [])
  return { data, loading }
}

// ---------------------------------------------------------------- 本地存档（按题）

const CODE_PREFIX = 'lc.huawei.code.'

export function loadHuaweiCode(id: string): string {
  try {
    return localStorage.getItem(CODE_PREFIX + id) ?? ''
  } catch {
    return ''
  }
}

export function saveHuaweiCode(id: string, code: string): void {
  try {
    if (code) localStorage.setItem(CODE_PREFIX + id, code)
    else localStorage.removeItem(CODE_PREFIX + id)
  } catch {
    // 配额满 / 隐私模式：静默忽略
  }
}

export function isHuaweiSolved(id: string): boolean {
  try {
    return localStorage.getItem('lc.huawei.solved.' + id) === '1'
  } catch {
    return false
  }
}

export function markHuaweiSolved(id: string): void {
  try {
    localStorage.setItem('lc.huawei.solved.' + id, '1')
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------- 掌握度三连标记

/**
 * 一道题的三连标记：看懂了 → 跑通了 → 自主实现。
 * 三个都可以手动点；「跑通了」在全部测试通过时会自动点亮（也可以手动取消）。
 * 旧版本只有「样例全部通过」一个 solved 标记，读的时候当作「跑通了」。
 */
export interface HuaweiMarks {
  understood: boolean
  ran: boolean
  solo: boolean
}

export type HuaweiMarkKey = keyof HuaweiMarks

export const EMPTY_HUAWEI_MARKS: HuaweiMarks = {
  understood: false,
  ran: false,
  solo: false,
}

const MARKS_PREFIX = 'lc.huawei.marks.'

export function loadHuaweiMarks(id: string): HuaweiMarks {
  try {
    const raw = localStorage.getItem(MARKS_PREFIX + id)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<HuaweiMarks> | null
      return {
        understood: parsed?.understood === true,
        ran: parsed?.ran === true,
        solo: parsed?.solo === true,
      }
    }
    // 老存档兼容：以前通过全部测试只写一个 solved 标记
    if (localStorage.getItem('lc.huawei.solved.' + id) === '1') {
      return { understood: false, ran: true, solo: false }
    }
    return { ...EMPTY_HUAWEI_MARKS }
  } catch {
    return { ...EMPTY_HUAWEI_MARKS }
  }
}

export function saveHuaweiMarks(id: string, marks: HuaweiMarks): void {
  try {
    localStorage.setItem(MARKS_PREFIX + id, JSON.stringify(marks))
    // 同步旧的 solved 标记，方便老逻辑/回滚还能认
    if (marks.ran) localStorage.setItem('lc.huawei.solved.' + id, '1')
    else localStorage.removeItem('lc.huawei.solved.' + id)
  } catch {
    // 配额满 / 隐私模式：静默忽略
  }
}

export interface HuaweiMarkSummary {
  understood: number
  ran: number
  solo: number
  total: number
  /** 整场考试的每一道题都点了「自主实现」 */
  allSolo: boolean
}

export function summarizeHuaweiMarks(ids: string[]): HuaweiMarkSummary {
  let understood = 0
  let ran = 0
  let solo = 0
  for (const id of ids) {
    const m = loadHuaweiMarks(id)
    if (m.understood) understood += 1
    if (m.ran) ran += 1
    if (m.solo) solo += 1
  }
  const total = ids.length
  return { understood, ran, solo, total, allSolo: total > 0 && solo === total }
}

// ---------------------------------------------------------------- 列表页滚动位置

const HW_SCROLL_KEY = 'lc.huawei.list.scroll.v1'

export function loadHuaweiScroll(): number {
  try {
    const raw = localStorage.getItem(HW_SCROLL_KEY)
    const value = raw ? Number(raw) : 0
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

export function saveHuaweiScroll(top: number): void {
  try {
    localStorage.setItem(HW_SCROLL_KEY, String(Math.max(0, Math.round(top))))
  } catch {
    // ignore
  }
}
