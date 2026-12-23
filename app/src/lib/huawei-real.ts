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
