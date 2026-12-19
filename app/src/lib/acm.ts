import { isDeepOrderFree, isOrderFree } from './answer-order'
import { judgeCase } from './cases'
import type { CaseVerdict } from './cases'
import type { ExamIoMode } from './exam-core'
import type { AcmCase, Example, Problem, TestCase } from './types'

const PRACTICE_IO_KEY = 'lc.ui.practice.ioMode'
export const PRACTICE_IO_EVENT = 'lc:practice-io-mode'

export function readPracticeIoMode(): ExamIoMode {
  try {
    return window.localStorage.getItem(PRACTICE_IO_KEY) === 'acm' ? 'acm' : 'core'
  } catch {
    return 'core'
  }
}

export function writePracticeIoMode(mode: ExamIoMode): ExamIoMode {
  const next: ExamIoMode = mode === 'acm' ? 'acm' : 'core'
  try {
    window.localStorage.setItem(PRACTICE_IO_KEY, next)
    window.dispatchEvent(new CustomEvent(PRACTICE_IO_EVENT, { detail: next }))
  } catch {
    // 静默兜底
  }
  return next
}

const LEVEL_TEXT: Record<string, string> = { Easy: '简单', Medium: '中等', Hard: '困难' }

/** 按顶层分隔符切开示例实参（忽略括号和引号里的逗号） */
function splitTopLevelArgs(text: string): string[] {
  const parts: string[] = []
  let cur = ''
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      cur += ch
      if (ch === '\\') {
        const next = text[i + 1]
        if (next !== undefined) {
          cur += next
          i += 1
        }
      } else if (ch === quote) {
        quote = ''
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    if (ch === '[' || ch === '(' || ch === '{') depth += 1
    else if (ch === ']' || ch === ')' || ch === '}') depth -= 1
    if (ch === ',' && depth <= 0) {
      if (cur.trim()) parts.push(cur.trim())
      cur = ''
      continue
    }
    cur += ch
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}

function stripParamAssign(raw: string): string {
  const idx = raw.indexOf('=')
  if (idx <= 0) return raw.trim()
  const left = raw.slice(0, idx).trim()
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(left)) {
    return raw.slice(idx + 1).trim()
  }
  return raw.trim()
}

function normalizeStdinLiteral(raw: string): string {
  return raw
    .trim()
    .replace(/\bNone\b/g, 'null')
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
}

/**
 * 把 LeetCode 示例拆成 ACM 标准输入（每行一个参数）。
 * 第一条示例如果解析为空且有 sampleTestCase，则回退到官方 sampleTestCase。
 */
export function parseExampleToStdin(
  example: Example,
  _paramNames: string[] = [],
  fallbackSample = '',
): string {
  const source = (example.callArgs || example.input || '').trim()
  if (source) {
    const parts = splitTopLevelArgs(source)
      .map(stripParamAssign)
      .map(normalizeStdinLiteral)
      .filter(Boolean)
    if (parts.length > 0) return parts.join('\n')
  }
  return fallbackSample.trim()
}

export function buildAcmCases(problem: Problem, sampleTestCase = ''): TestCase[] {
  const prebuilt = problem.acm?.cases
  if (prebuilt?.length) {
    return prebuilt.map((item, index) => ({
      id: `case-${index + 1}`,
      call: item.stdin,
      expected: item.stdout,
      expectEmpty: item.expectEmpty === true,
      kind: 'example',
    }))
  }
  const examples = problem.examples ?? []
  if (!examples.length) {
    return [
      {
        id: 'case-1',
        call: sampleTestCase.trim(),
        expected: '',
        kind: 'example',
      },
    ]
  }
  return examples.map((example, index) => ({
    id: `case-${index + 1}`,
    call: parseExampleToStdin(
      example,
      example.params.length ? example.params : problem.params,
      index === 0 ? sampleTestCase : '',
    ),
    expected: (example.output ?? '').trim(),
    kind: 'example',
  }))
}

export function buildAcmStarter(problem: Problem, paramNames?: string[]): string {
  const level = LEVEL_TEXT[problem.level] ?? ''
  const title = `${problem.no}. ${problem.title}${level ? `（${level}）` : ''} · ACM 模式`
  const params = (paramNames?.length ? paramNames : problem.params) ?? []
  const inputGuide = params.length
    ? `# 按标准输入规范从 sys.stdin 读取参数（${params.join(', ')}）`
    : '# 从标准输入 sys.stdin 读取数据，并通过 print 输出结果'

  return [
    `# ${title}`,
    inputGuide,
    'import sys',
    '',
    '',
    'def solve() -> None:',
    '    lines = [line for line in sys.stdin.read().splitlines() if line != ""]',
    '    # 在这里解析输入，并通过 print(...) 输出标准答案',
    '    pass',
    '',
    '',
    'if __name__ == "__main__":',
    '    solve()',
    '',
  ].join('\n')
}

export function normalizeAcmOutput(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()
}

function acmLines(text: string): string[] {
  if (!text) return []
  return text.split('\n').map((line) => line.trim().replace(/\s+/g, ' '))
}

export function judgeAcmCase(
  actualStdout: string,
  expected: string,
  error: string,
  problemNo = '',
  expectEmpty = false,
): CaseVerdict {
  const err = (error ?? '').trim()
  const exp = normalizeAcmOutput(expected ?? '')
  const act = normalizeAcmOutput(actualStdout ?? '')

  if (err) return { ok: false, reason: 'error' }
  if (expectEmpty && !exp) {
    return act === '' ? { ok: true } : { ok: false, reason: 'expected' }
  }
  if (!exp) return { ok: null }
  if (act === exp) return { ok: true }

  const actLines = acmLines(act)
  const expLines = acmLines(exp)
  if (actLines.length === expLines.length && actLines.every((l, i) => l === expLines[i])) {
    return { ok: true }
  }

  // 答案顺序无关白名单（如 15 三数之和 / 46 全排列 / 22 括号生成）：按行或深层集合比对
  if (isOrderFree(problemNo)) {
    const deep = isDeepOrderFree(problemNo)
    const normRow = (row: string) => (deep ? row.split(' ').sort().join(' ') : row)
    if (actLines.length === 1 && expLines.length === 1 && deep) {
      if (normRow(actLines[0]) === normRow(expLines[0])) return { ok: true, orderFree: true }
    } else if (actLines.length === expLines.length) {
      const aSorted = actLines.map(normRow).sort()
      const eSorted = expLines.map(normRow).sort()
      if (aSorted.every((l, i) => l === eSorted[i])) return { ok: true, orderFree: true }
    }
  }

  // 单行或结构化输出兜底：兼容 True/true、[0, 1]/[0,1] 等写法差异
  if (!exp.includes('\n') && !act.includes('\n')) {
    const verdict = judgeCase({
      repr: act,
      expected: exp,
      error: '',
      problemNo,
      kind: 'example',
    })
    if (verdict.ok === true) return verdict
  }

  return { ok: false, reason: 'expected' }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * 把题目正文里嵌的 LeetCode 示例块（nums = [...], target = ...）
 * 按序替换为真实的 ACM 标准输入/输出，避免考场左右两边格式割裂。
 */
export function toAcmStatementHtml(html: string, acmCases: AcmCase[]): string {
  if (!html || !acmCases.length || typeof DOMParser === 'undefined') return html
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const blocks = Array.from(doc.querySelectorAll('.example-block, pre')).filter((el) => {
      if (el.tagName === 'PRE' && el.closest('.example-block')) return false
      const text = el.textContent ?? ''
      return /输入\s*[:：]/.test(text) && /输出\s*[:：]/.test(text)
    })
    blocks.forEach((el, idx) => {
      const item = acmCases[idx]
      if (!item) return
      const outText = item.stdout || (item.expectEmpty ? '（空行）' : '（无）')
      if (el.classList.contains('example-block')) {
        const ps = Array.from(el.querySelectorAll(':scope > p'))
        for (const p of ps) {
          const text = (p.textContent ?? '').trim()
          if (/^输入\s*[:：]/.test(text)) {
            const pre = doc.createElement('pre')
            pre.textContent = item.stdin
            p.innerHTML = '<strong>标准输入：</strong>'
            p.insertAdjacentElement('afterend', pre)
          } else if (/^输出\s*[:：]/.test(text)) {
            const pre = doc.createElement('pre')
            pre.textContent = outText
            p.innerHTML = '<strong>标准输出：</strong>'
            p.insertAdjacentElement('afterend', pre)
          }
        }
        return
      }
      const rawText = el.textContent ?? ''
      const explainMatch = rawText.match(/(解释\s*[:：][\s\S]*)$/)
      const explainPart = explainMatch
        ? `\n<strong>解释：</strong>${escapeHtml(explainMatch[1].replace(/^解释\s*[:：]\s*/, '').trim())}`
        : ''
      el.innerHTML = `<strong>标准输入：</strong>\n${escapeHtml(item.stdin)}\n<strong>标准输出：</strong>\n${escapeHtml(outText)}${explainPart}`
    })
    return doc.body.innerHTML
  } catch {
    return html
  }
}
