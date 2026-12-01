/**
 * 「下一题」跟随当前筛选集合。
 * ---------------------------------------------------------------------------
 * 来源：熟练者/高手画像都提到 —— 在「困难 + 动态规划」里刷题，点「下一题」跳到
 * 43 字符串相乘（字符串专题），等于每次换题都要重新筛一遍。
 *
 * 做法：题库页打开某道题时，把**当前筛选后的完整题号顺序**存进 sessionStorage
 * （一次浏览的临时状态，不进学习存档），题目页据此算上一题 / 下一题。
 * 找不到记录时（从今日页、命令面板、错题本直接进题）回落到全量顺序，行为不变。
 */
const KEY = 'lc.nav.order'
/** 全量 4504 道也就 ~30KB，留一点余量；再大就不要了（不是正常路径） */
const MAX_ITEMS = 6000

export interface NavOrder {
  at: number
  /** 筛选条件的签名（scrollKeyOf），只用来判断「还是不是同一批」 */
  sig: string
  /** 给人看的一句话，例如「困难 · 动态规划 · 未开始」 */
  label: string
  nos: string[]
}

export interface NavNeighbors {
  prev?: string
  next?: string
  /** 1-based，用于「第 3 / 22 道」 */
  index: number
  total: number
  label: string
}

export function saveNavOrder(sig: string, label: string, nos: string[]): void {
  try {
    if (!nos.length || nos.length > MAX_ITEMS) return
    const payload: NavOrder = { at: Date.now(), sig, label, nos }
    sessionStorage.setItem(KEY, JSON.stringify(payload))
  } catch {
    // 隐私模式 / 配额满：退化成全量顺序，不影响做题
  }
}

export function loadNavNeighbors(no: string): NavNeighbors | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<NavOrder>
    if (!Array.isArray(parsed.nos) || !parsed.nos.length) return null
    const index = parsed.nos.indexOf(no)
    if (index < 0) return null
    return {
      prev: index > 0 ? parsed.nos[index - 1] : undefined,
      next: index < parsed.nos.length - 1 ? parsed.nos[index + 1] : undefined,
      index: index + 1,
      total: parsed.nos.length,
      label: typeof parsed.label === 'string' ? parsed.label : '',
    }
  } catch {
    return null
  }
}

export function clearNavOrder(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // 同 saveNavOrder
  }
}
