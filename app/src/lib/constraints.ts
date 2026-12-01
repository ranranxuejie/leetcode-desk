/**
 * 题面约束解析 · 给自动边界用例「做减法」
 * ---------------------------------------------------------------------------
 * 来源：多个画像都提到「边界用例有点过分」——
 * 比如 1. 两数之和题面写 `2 <= nums.length <= 10^4`，自动生成的边界用例里却有
 * `Solution().twoSum(nums=[], target=0)`；正确的解在空列表上会 IndexError，
 * 于是被标成失败，打断「专注写算法」的思路。
 *
 * 做法：从题面「提示」里把约束抠出来（`2 <= nums.length <= 10^4` 这类），
 * 再看自动用例的实参是否越界。越界的用例**默认不跑**，收进「超出题面约束」折叠区，
 * 用户想看再点开。
 *
 * 解析策略是**保守**的：认不出来就返回空规则表（等于不启用），绝不因为解析失败
 * 把正常用例藏起来。
 */

export interface ConstraintParam {
  name: string
  /** LeetCode 的类型名：integer / integer[] / string / character[][] … */
  type: string
}

export interface ConstraintRule {
  /** 参数名（数组长度规则也算在数组参数上） */
  param: string
  /** len = 数组/字符串长度；elem = 数组元素；value = 标量参数 */
  kind: 'len' | 'elem' | 'value'
  min?: number
  max?: number
  /** 题面原文里的那一条，用于给用户解释「为什么这条被藏了」 */
  text: string
}

const NUM = '(-?(?:\\d+(?:\\.\\d+)?(?:\\s*\\^\\s*\\d+|e[+-]?\\d+)?))'

/** 把题面 HTML 压成「一行一条约束」的纯文本，同时把 <sup>4</sup> 变成 ^4 */
function flatten(html: string): string {
  const text = html
    .replace(/<sup[^>]*>/gi, '^')
    .replace(/<\/sup>/gi, '')
    .replace(/<li[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&le;/g, '<=')
    .replace(/&ge;/g, '>=')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[×✕]/g, '*')
  return normalizeNumbers(text)
}

/**
 * 把 `2 * 10^4` / `10^9` / `2^31 - 1` 这类写法折成十进制数字。
 * 不做这一步会踩坑：42 的约束是 `1 <= n <= 2 * 10^4`，只认到 `2` 就会把长度 5 的
 * 合法用例判成「超出约束」—— 藏掉正确用例比不藏更糟。
 */
function normalizeNumbers(text: string): string {
  return text
    .replace(/(\d+(?:\.\d+)?)\s*\*\s*10\s*\^\s*(\d+)/g, (_, base: string, exp: string) =>
      String(Number(base) * 10 ** Number(exp)),
    )
    .replace(/2\s*\^\s*31\s*-\s*1/g, String(2 ** 31 - 1))
    .replace(/2\s*\^\s*32\s*-\s*1/g, String(2 ** 32 - 1))
    .replace(/(\d+(?:\.\d+)?)\s*\^\s*(\d+)/g, (_, base: string, exp: string) =>
      String(Number(base) ** Number(exp)),
    )
}

/** `10^4` / `10 ** 4` / `1e5` / `-10^9` / `2^31 - 1` 都折成数字 */
function toNumber(raw: string): number | null {
  const text = raw.replace(/\s+/g, '')
  const pow = text.match(/^(-?\d+(?:\.\d+)?)\^(\d+)$/)
  if (pow) {
    const value = Number(pow[1]) ** Number(pow[2])
    return Number.isFinite(value) ? value : null
  }
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

/** 一条比较式 `A op B` 里的「变量侧」规范化：nums.length / nums[i] / nums / n */
function classify(token: string): { param: string; kind: 'len' | 'elem' | 'value' } | null {
  const text = token.trim()
  const len = text.match(/^([A-Za-z_]\w*)\.length$/)
  if (len) return { param: len[1], kind: 'len' }
  const elem = text.match(/^([A-Za-z_]\w*)\[[^\]]+\]$/)
  if (elem) return { param: elem[1], kind: 'elem' }
  if (/^[A-Za-z_]\w*$/.test(text)) return { param: text, kind: 'value' }
  return null
}

/**
 * 从题面 HTML + 参数表里抽约束。
 * 只认「参数（或它的 .length / [i]）夹在数字之间」的写法，别的一律忽略。
 */
export function parseConstraints(html: string, params: ConstraintParam[]): ConstraintRule[] {
  if (!html) return []
  const names = new Set(params.map((item) => item.name))
  const rules: ConstraintRule[] = []
  const aliases = new Map<string, string>() // n -> nums.length

  const lines = flatten(html).split('\n')
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, ' ').trim()
    if (!line) continue
    // 别名：n == nums.length（后面 1 <= n <= 100 就能映射到数组长度）
    const aliasRe = new RegExp(`([A-Za-z_]\\w*)\\s*==\\s*([A-Za-z_]\\w*\\.length)`, 'g')
    let alias: RegExpExecArray | null
    while ((alias = aliasRe.exec(line))) {
      aliases.set(alias[1], alias[2])
    }

    const push = (rule: ConstraintRule) => {
      if (!names.has(rule.param)) return
      if (rule.min === undefined && rule.max === undefined) return
      rules.push(rule)
    }

    // 两侧夹：`2 <= nums.length <= 10^4`
    const twoSided = new RegExp(`${NUM}\\s*<=\\s*([A-Za-z_][\\w.\\[\\]]*)\\s*<=\\s*${NUM}`, 'g')
    let match: RegExpExecArray | null
    const consumed: Array<[number, number]> = []
    while ((match = twoSided.exec(line))) {
      consumed.push([match.index, match.index + match[0].length])
      const min = toNumber(match[1])
      const max = toNumber(match[3])
      const target = resolve(match[2], aliases)
      const info = target ? classify(target) : null
      if (!info || min === null || max === null) continue
      push({ param: info.param, kind: info.kind, min, max, text: line })
    }

    // 单边：`nums.length >= 1` / `k <= 10^4` / `nums[i] >= 0`
    const single = new RegExp(
      `([A-Za-z_][\\w.\\[\\]]*)\\s*(<=|<|>=|>)\\s*${NUM}`,
      'g',
    )
    while ((match = single.exec(line))) {
      if (consumed.some(([start, end]) => match!.index >= start && match!.index < end)) continue
      const target = resolve(match[1], aliases)
      const info = target ? classify(target) : null
      const bound = toNumber(match[3])
      if (!info || bound === null) continue
      const op = match[2]
      if (op === '<=') push({ param: info.param, kind: info.kind, max: bound, text: line })
      else if (op === '<') push({ param: info.param, kind: info.kind, max: bound - 1, text: line })
      else if (op === '>=') push({ param: info.param, kind: info.kind, min: bound, text: line })
      else push({ param: info.param, kind: info.kind, min: bound + 1, text: line })
    }

    // 反向单边：`1 <= n`（变量在右边）
    const reversed = new RegExp(
      `${NUM}\\s*(<=|<|>=|>)\\s*([A-Za-z_][\\w.\\[\\]]*)`,
      'g',
    )
    while ((match = reversed.exec(line))) {
      if (consumed.some(([start, end]) => match!.index >= start && match!.index < end)) continue
      const target = resolve(match[2], aliases)
      const info = target ? classify(target) : null
      const bound = toNumber(match[1])
      if (!info || bound === null) continue
      const op = match[3]
      if (op === '<=') push({ param: info.param, kind: info.kind, min: bound, text: line })
      else if (op === '<') push({ param: info.param, kind: info.kind, min: bound + 1, text: line })
      else if (op === '>=') push({ param: info.param, kind: info.kind, max: bound, text: line })
      else push({ param: info.param, kind: info.kind, max: bound - 1, text: line })
    }
  }

  // 同一参数同一 kind 的多条规则合并成最紧的一条
  const merged = new Map<string, ConstraintRule>()
  for (const rule of rules) {
    const key = `${rule.param}|${rule.kind}`
    const prev = merged.get(key)
    if (!prev) {
      merged.set(key, { ...rule })
      continue
    }
    const min = Math.max(prev.min ?? -Infinity, rule.min ?? -Infinity)
    const max = Math.min(prev.max ?? Infinity, rule.max ?? Infinity)
    merged.set(key, {
      param: rule.param,
      kind: rule.kind,
      min: Number.isFinite(min) ? min : undefined,
      max: Number.isFinite(max) ? max : undefined,
      text: prev.text.length >= rule.text.length ? prev.text : rule.text,
    })
  }
  return Array.from(merged.values())
}

function resolve(token: string, aliases: Map<string, string>): string {
  return aliases.get(token) ?? token
}

/* ================================================================ 用例侧 */

type PyValue = number | string | boolean | null | PyValue[]

/** 极简 Python 字面量解析：数字 / 字符串 / True / False / None / 列表 */
function parsePy(text: string): PyValue | undefined {
  let i = 0
  const src = text.trim()

  const skip = () => {
    while (i < src.length && /\s/.test(src[i])) i += 1
  }
  const parseValue = (): PyValue | undefined => {
    skip()
    if (src[i] === '[') {
      i += 1
      const out: PyValue[] = []
      skip()
      if (src[i] === ']') {
        i += 1
        return out
      }
      for (;;) {
        const item = parseValue()
        if (item === undefined) return undefined
        out.push(item)
        skip()
        if (src[i] === ',') {
          i += 1
          continue
        }
        if (src[i] === ']') {
          i += 1
          return out
        }
        return undefined
      }
    }
    if (src[i] === '"' || src[i] === "'") {
      const quote = src[i]
      i += 1
      let out = ''
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          i += 1
          out += src[i]
        } else {
          out += src[i]
        }
        i += 1
      }
      if (src[i] !== quote) return undefined
      i += 1
      return out
    }
    const word = src.slice(i).match(/^(True|False|None)/)
    if (word) {
      i += word[0].length
      return word[1] === 'True' ? true : word[1] === 'False' ? false : null
    }
    const num = src.slice(i).match(/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i)
    if (num) {
      i += num[0].length
      const value = Number(num[0])
      return Number.isFinite(value) ? value : undefined
    }
    // 认不出来的东西（ListNode(...)、嵌套对象…）整条放弃
    return undefined
  }

  const value = parseValue()
  skip()
  if (value === undefined || i !== src.length) return undefined
  return value
}

/** 把 `nums=[], target=0` 拆成 [{name:'nums', value:[]}, …] */
function parseCallArgs(call: string): Map<string, PyValue> | null {
  // 调用表达式是 `Solution().twoSum(nums=[], target=0)`：最外层那个 `(` 属于 `Solution()`，
  // 真正带实参的是最后一个括号组。从末尾的 `)` 往回配平，拿到的才是方法调用的实参。
  const close = call.lastIndexOf(')')
  if (close < 0) return null
  let depth = 0
  let open = -1
  for (let i = close; i >= 0; i -= 1) {
    const ch = call[i]
    if (ch === ')') depth += 1
    else if (ch === '(') {
      depth -= 1
      if (depth === 0) {
        open = i
        break
      }
    }
  }
  if (open < 0) return null
  const body = call.slice(open + 1, close)
  const args = new Map<string, PyValue>()
  // 顶层逗号切分
  const chunks: string[] = []
  let start = 0
  depth = 0
  let quote: string | null = null
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[' || ch === '{') depth += 1
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1
    else if (ch === ',' && depth === 0) {
      chunks.push(body.slice(start, i))
      start = i + 1
    }
  }
  chunks.push(body.slice(start))

  for (const chunk of chunks) {
    const trimmed = chunk.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) return null
    const name = trimmed.slice(0, eq).trim()
    const value = parsePy(trimmed.slice(eq + 1))
    if (value === undefined) return null
    args.set(name, value)
  }
  return args
}

function fmtBound(rule: ConstraintRule): string {
  const parts: string[] = []
  if (rule.min !== undefined && rule.max !== undefined) parts.push(`${rule.min} ~ ${rule.max}`)
  else if (rule.min !== undefined) parts.push(`≥ ${rule.min}`)
  else if (rule.max !== undefined) parts.push(`≤ ${rule.max}`)
  const subject = rule.kind === 'len' ? `${rule.param}.length` : rule.kind === 'elem' ? `${rule.param}[i]` : rule.param
  return `${subject} ${parts.join(' ')}`
}

/**
 * 这条用例是否越出题面约束。返回一句人话（用于 UI 解释），没越界返回 null。
 * 只检查**能确定**的东西：数组/字符串长度、数字标量、一维数字数组的元素。
 */
export function outOfConstraintReason(call: string, rules: ConstraintRule[]): string | null {
  if (!rules.length) return null
  const args = parseCallArgs(call)
  if (!args) return null

  for (const rule of rules) {
    const value = args.get(rule.param)
    if (value === undefined) continue

    if (rule.kind === 'len') {
      if (typeof value !== 'string' && !Array.isArray(value)) continue
      const length = value.length
      if (rule.min !== undefined && length < rule.min) {
        return `${fmtBound(rule)}，这条输入长度是 ${length}${length === 0 ? '（空）' : ''}`
      }
      if (rule.max !== undefined && length > rule.max) {
        return `${fmtBound(rule)}，这条输入长度是 ${length}`
      }
      continue
    }

    if (rule.kind === 'value') {
      if (typeof value !== 'number') continue
      if (rule.min !== undefined && value < rule.min) return `${fmtBound(rule)}，这条输入是 ${value}`
      if (rule.max !== undefined && value > rule.max) return `${fmtBound(rule)}，这条输入是 ${value}`
      continue
    }

    // elem：只处理一维数字数组
    if (!Array.isArray(value)) continue
    if (!value.every((item) => typeof item === 'number')) continue
    for (const item of value as number[]) {
      if (rule.min !== undefined && item < rule.min) return `${fmtBound(rule)}，数组里有 ${item}`
      if (rule.max !== undefined && item > rule.max) return `${fmtBound(rule)}，数组里有 ${item}`
    }
  }
  return null
}
