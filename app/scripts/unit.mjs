#!/usr/bin/env node
/**
 * 纯函数单测：在浏览器里 import 真实的 TS 模块跑断言（不装测试框架、不引依赖）。
 *
 * 覆盖判题与筛选的「容易悄悄改坏」的纯逻辑：
 *   - judgeCase 四条规则（有期望 / 无期望抛异常 / 类型不符 / 只运行）
 *   - 顺序不唯一的白名单口径
 *   - normalizeOutput / 存档归一化 / 筛选 key
 *
 * 用法：npm run unit   （需要 npm run dev 已在 5173）
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = process.env.CDP_PORT || 9222
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

async function cdpReady() {
  try {
    return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok
  } catch {
    return false
  }
}

async function ensureChrome() {
  if (await cdpReady()) return null
  const chrome = CHROME_CANDIDATES.find((path) => existsSync(path))
  if (!chrome) {
    console.error('找不到 Chrome。')
    process.exit(2)
  }
  const child = spawn(
    chrome,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${join(tmpdir(), `lc-unit-${Date.now()}`)}`,
      '--no-first-run',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  for (let i = 0; i < 40; i += 1) {
    await sleep(250)
    if (await cdpReady()) return child
  }
  child.kill()
  process.exit(2)
}

/** 在页面里跑的断言集：返回 [{name, pass, detail}] */
const SUITE = String.raw`
(async () => {
  const cases = await import('/src/lib/cases.ts')
  const order = await import('/src/lib/answer-order.ts')
  const utils = await import('/src/lib/utils.ts')
  const filters = await import('/src/lib/filters.ts')
  const constraints = await import('/src/lib/constraints.ts')
  const ai = await import('/src/lib/ai.ts')
  const starter = await import('/src/lib/starter.ts')
  const panelFont = await import('/src/lib/panel-font.ts')
  const acm = await import('/src/lib/acm.ts')
  const examCore = await import('/src/lib/exam-core.ts')
  const hw = await import('/src/lib/huawei-real.ts')

  const out = []
  const t = (name, fn) => {
    try {
      const value = fn()
      out.push({ name, pass: value === true, detail: value === true ? '' : String(value) })
    } catch (error) {
      out.push({ name, pass: false, detail: 'throw: ' + error.message })
    }
  }

  // ---- judgeCase 四条规则 ----
  t('有期望且相符 → 通过', () => cases.judgeCase({ call: 'f(1)', expected: '[1,2]', repr: '[1, 2]', error: '' }).ok === true)
  t('有期望但不符 → 失败', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '[1,2]', repr: '[1,3]', error: '' })
    return v.ok === false && v.reason === 'expected'
  })
  t('无期望 + 抛异常 → 失败', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '', repr: '', error: 'IndexError' })
    return v.ok === false && v.reason === 'error'
  })
  t('无期望 + 类型不符 → 失败', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '', repr: 'None', error: '', returnType: 'integer[]' })
    return v.ok === false && v.reason === 'type'
  })
  t('无期望 + 没报错 + 类型对 → 只运行', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '', repr: '[1]', error: '', returnType: 'integer[]' })
    return v.ok === null
  })
  t('调用为空 → 不判定', () => cases.judgeCase({ call: '', expected: '[1]', repr: '[1]', error: '' }).ok === null)
  t('原地修改题 → 不判定', () => {
    const v = cases.judgeCase({ call: 'f([1])', expected: '[1]', repr: 'None', error: '', inPlace: true })
    return v.ok === null && v.reason === 'inplace'
  })

  // ---- 软失败 ----
  t('边界用例不符 → 软失败', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '[1]', repr: '[2]', error: '', kind: 'edge' })
    return v.ok === false && v.soft === true
  })
  t('官方示例不符 → 硬失败', () => {
    const v = cases.judgeCase({ call: 'f(1)', expected: '[1]', repr: '[2]', error: '', kind: 'example' })
    return v.ok === false && v.soft !== true
  })
  t('极端输入报错 → 软失败', () => {
    const v = cases.judgeCase({ call: 'f(2**31)', expected: '', repr: '', error: 'RecursionError', extreme: true })
    return v.ok === false && v.soft === true
  })

  // ---- 顺序不唯一 ----
  t('46 全排列顺序不同 → 通过', () => {
    const v = cases.judgeCase({ call: 'f([1,2])', expected: '[[1,2],[2,1]]', repr: '[[2,1],[1,2]]', error: '', problemNo: '46' })
    return v.ok === true && v.orderFree === true
  })
  t('49 组内顺序不同 → 通过', () => {
    const v = cases.judgeCase({ call: 'f(["a"])', expected: '[["ab","ba"]]', repr: '[["ba","ab"]]', error: '', problemNo: '49' })
    return v.ok === true
  })
  t('89 同集合不同序列 → 失败', () => {
    const v = cases.judgeCase({ call: 'f(2)', expected: '[0,1,3,2]', repr: '[0,1,2,3]', error: '', problemNo: '89' })
    return v.ok === false
  })
  t('48 顺序敏感题顺序不同 → 失败', () => {
    const v = cases.judgeCase({ call: 'f([[1,2],[3,4]])', expected: '[[1,2],[3,4]]', repr: '[[3,4],[1,2]]', error: '', problemNo: '48' })
    return v.ok === false
  })
  t('白名单内不同答案集 → 失败', () => {
    const v = cases.judgeCase({ call: 'f([1])', expected: '[[1,2]]', repr: '[[1,3]]', error: '', problemNo: '46' })
    return v.ok === false
  })

  // ---- 输出归一化 ----
  t('normalizeOutput 忽略引号/空白/True-None', () => utils.normalizeOutput("['a', True, None]") === utils.normalizeOutput('["a", true, null]'))
  t('normalizeOutput 区分不同值', () => utils.normalizeOutput('[1]') !== utils.normalizeOutput('[2]'))

  // ---- 筛选 ----
  const base = filters.defaultProblemsFilter ? filters.defaultProblemsFilter() : { query: '', tier: '全部', level: '全部', status: '全部', category: '全部', sort: 'path', scope: 'all' }
  t('scrollKeyOf 不含搜索词', () => {
    const a = filters.scrollKeyOf({ ...base, query: 'a' })
    const b = filters.scrollKeyOf({ ...base, query: 'bb' })
    return a === b
  })
  t('scrollKeyOf 区分范围', () => filters.scrollKeyOf(base) !== filters.scrollKeyOf({ ...base, scope: 'hot100' }))

  // ---- 用例构建 ----
  t('buildEdgeCases 过滤空 call', () => {
    const built = cases.buildEdgeCases({ no: '1', edgeCases: [{ call: '', expected: '[]' }, { call: 'f(1)', expected: '' }] })
    return built.length === 1 && built[0].call === 'f(1)'
  })
  t('mergeEdgeCases 按 call 去重', () => {
    const merged = cases.mergeEdgeCases(
      [{ id: 'case-1', call: 'f(1)', expected: '[1]', kind: 'example' }],
      [{ id: 'edge-data-0', call: 'f(1)', expected: '[1]', kind: 'edge' }],
    )
    return merged.length === 1
  })
  t('persistableCases 不含数据边界用例', () => {
    const kept = cases.persistableCases([
      { id: 'case-1', call: 'f(1)', expected: '[1]', kind: 'example' },
      { id: 'edge-data-0', call: 'f(2)', expected: '', kind: 'edge' },
    ])
    return kept.length === 1 && kept[0].id === 'case-1'
  })
  t('模板代码识别（等于 starter）', () => cases.isUntouchedStarter('class Solution:\n    def f(self):\n        pass\n', 'class Solution:\n    def f(self):\n        pass\n') === true)
  t('模板代码识别（写过实现不算）', () => cases.isUntouchedStarter('class Solution:\n    def f(self):\n        return 1\n', 'class Solution:\n    def f(self):\n        pass\n') === false)

  // ---- 排序与复习节奏 ----
  t('noRank 普通题号按数字排', () => utils.noRank('2') < utils.noRank('10'))
  t('noRank 非数字题号排在后面', () => utils.noRank('1') < utils.noRank('LCP 01'))
  t('noRank 面试题排最后', () => utils.noRank('LCS 01') < utils.noRank('面试题 08.06'))
  t('isDue 非错题不到期', () => utils.isDue({ wrong: false, reviews: [] }) === false)
  t('isDue 错题且没复习过 → 到期', () => utils.isDue({ wrong: true, reviews: [] }) === true)
  t('isDue 刚复习完不到期', () =>
    utils.isDue({ wrong: true, reviews: [{ at: Date.now(), result: 'pass' }] }) === false)
  t('isDue 隔很久的复习 → 到期', () =>
    utils.isDue({ wrong: true, reviews: [{ at: Date.now() - 30 * 86400000, result: 'pass' }] }) === true)
  t('relativeDay 刚刚', () => utils.relativeDay(Date.now()) === '刚刚')
  t('relativeDay 空值 → 还没开始', () => utils.relativeDay(undefined) === '还没开始')
  t('relativeDay 昨天', () => utils.relativeDay(Date.now() - 86400000) === '昨天')

  // ---- 题面约束解析（自动边界用例「做减法」）----
  const html1 = '<ul><li><code>2 &lt;= nums.length &lt;= 10<sup>4</sup></code></li>' +
    '<li><code>-10<sup>9</sup> &lt;= nums[i] &lt;= 10<sup>9</sup></code></li>' +
    '<li><code>-10<sup>9</sup> &lt;= target &lt;= 10<sup>9</sup></code></li></ul>'
  const params1 = [{ name: 'nums', type: 'integer[]' }, { name: 'target', type: 'integer' }]
  const rules1 = constraints.parseConstraints(html1, params1)
  t('约束解析：nums.length 2~10^4', () => {
    const rule = rules1.find((r) => r.param === 'nums' && r.kind === 'len')
    return Boolean(rule) && rule.min === 2 && rule.max === 10000
  })
  t('约束解析：nums[i] 与 target 的 ±10^9', () => {
    const elem = rules1.find((r) => r.param === 'nums' && r.kind === 'elem')
    const target = rules1.find((r) => r.param === 'target')
    return elem?.min === -1e9 && elem?.max === 1e9 && target?.min === -1e9 && target?.max === 1e9
  })
  t('约束解析：空列表被判定越界', () =>
    Boolean(constraints.outOfConstraintReason('Solution().twoSum(nums=[], target=0)', rules1)))
  t('约束解析：合法输入不越界', () =>
    constraints.outOfConstraintReason('Solution().twoSum(nums=[2,7], target=9)', rules1) === null)
  t('约束解析：数组元素越界被判定', () =>
    Boolean(constraints.outOfConstraintReason('Solution().twoSum(nums=[2,7], target=-2147483648)', rules1)))
  // 42 的约束是 1 <= n <= 2 * 10^4（别名 + 乘法）：只认到 2 会把长度 5 的合法用例藏掉
  const rules42 = constraints.parseConstraints(
    '<li><code>n == height.length</code></li><li><code>1 &lt;= n &lt;= 2 * 10<sup>4</sup></code></li>',
    [{ name: 'height', type: 'integer[]' }],
  )
  t('约束解析：2 * 10^4 与 n == height.length 别名', () => {
    const rule = rules42.find((r) => r.param === 'height' && r.kind === 'len')
    return Boolean(rule) && rule.min === 1 && rule.max === 20000
  })
  t('约束解析：认不出约束时返回空（不启用过滤）', () =>
    constraints.parseConstraints('<p>给你一个数组，返回答案。</p>', params1).length === 0)

  // ---- AI 判题与问答（先解析后评分/判定 + 字体偏好 + 消息清洗）----
  const sampleProblem = {
    no: '1',
    title: '两数之和',
    level: 'Easy',
    tags: ['数组', '哈希表'],
    method: 'twoSum',
    params: ['nums', 'target'],
    statementHtml: '<p>给定一个整数数组 nums 和一个整数目标值 target。</p>',
    examples: [{ input: 'nums = [2,7,11,15], target = 9', output: '[0,1]', explain: '', callArgs: '', params: [] }],
    complexity: { time: 'O(n)', space: 'O(n)', loops: '一层哈希', why: '边存边查' },
  }
  const judgePrompt = ai.buildJudgeSystemPrompt(sampleProblem, null)
  t('AI 判题提示词：先解析后评分与结论', () => {
    const iParse = judgePrompt.indexOf('【代码解析与问题定位】')
    const iTrace = judgePrompt.indexOf('【实际会发生什么】')
    const iScore = judgePrompt.indexOf('【评分】')
    const iEnd = judgePrompt.indexOf('【结论】')
    return iParse >= 0 && iTrace > iParse && iScore > iTrace && iEnd > iScore
  })
  t('AI parseVerdict：先解析含通过字样、末尾判不通过 → fail', () =>
    ai.parseVerdict('【代码解析与问题定位】示例1通过了，但空输入会报错。\n【结论】❌ 不通过') === 'fail')
  t('AI parseVerdict：Markdown 加粗换行格式 → pass', () =>
    ai.parseVerdict('### 【结论】\n**✅ 通过**') === 'pass')
  t('AI parseVerdict：无法确定 → unknown', () =>
    ai.parseVerdict('【结论】⚠️ 无法确定，需要补充边界条件') === 'unknown')
  t('AI parseVerdict：普通问答不兜底误判', () =>
    ai.parseVerdict('如果这里不加判断就会不通过，建议补一个边界检查。', { allowFallback: false }) === null)
  t('AI parseVerdict：allowFallback 末尾含 ✅ → pass', () =>
    ai.parseVerdict('逻辑完整且边界都覆盖了 ✅', { allowFallback: true }) === 'pass')
  t('AI parseScore：正常/小数/中文分/夹断/缺失', () =>
    ai.parseScore('【评分】8/10') === 8 &&
    ai.parseScore('【评分】\n**9.5 / 10**') === 9.5 &&
    ai.parseScore('【评分】：6分') === 6 &&
    ai.parseScore('【评分】15/10') === 10 &&
    ai.parseScore('这段回答没有评分') === null)
  t('AI clampAiFont：范围夹断与 NaN 回退', () =>
    ai.clampAiFont(8) === 12 && ai.clampAiFont(30) === 22 && ai.clampAiFont(Number.NaN) === 14)
  t('AI normalizeApiMessages：去前导 assistant 并合并连续同角色', () => {
    const cleaned = ai.normalizeApiMessages([
      { role: 'assistant', content: '废话' },
      { role: 'user', content: '第一问（未回复）' },
      { role: 'user', content: '第二问' },
      { role: 'assistant', content: '回答' },
    ])
    return (
      cleaned.length === 2 &&
      cleaned[0].role === 'user' &&
      cleaned[0].content === '第二问' &&
      cleaned[1].role === 'assistant' &&
      cleaned[1].content === '回答'
    )
  })
  t('starter buildStarter：不在模板头部剧透最优复杂度', () => {
    const code = starter.buildStarter(sampleProblem, [])
    return !code.includes('# 最优：') && code.includes('# 提示：')
  })
  t('panelFont clampPanelFont：范围夹断与 NaN 回退', () =>
    panelFont.clampPanelFont(5) === 11 &&
    panelFont.clampPanelFont(99) === 20 &&
    panelFont.clampPanelFont(Number.NaN) === 12)
  t('panelFont write/readPanelFont：用例/控制台/终端独立持久化', () => {
    panelFont.writePanelFont('cases', 15)
    panelFont.writePanelFont('console', 16)
    panelFont.writePanelFont('term', 17)
    const ok =
      panelFont.readPanelFont('cases') === 15 &&
      panelFont.readPanelFont('console') === 16 &&
      panelFont.readPanelFont('term') === 17
    panelFont.writePanelFont('cases', panelFont.PANEL_FONT_DEFAULT)
    panelFont.writePanelFont('console', panelFont.PANEL_FONT_DEFAULT)
    panelFont.writePanelFont('term', panelFont.PANEL_FONT_DEFAULT)
    return ok
  })

  // ---- starter examMode & ACM & examCore ----
  t('starter examMode：省略一句话与提示防止面试剧透', () => {
    const code = starter.buildStarter(sampleProblem, ['**一句话**：双指针逼近'], { examMode: true })
    return !code.includes('# 一句话：') && !code.includes('# 提示：') && code.includes('class Solution:')
  })

  t('acm parseExampleToStdin：多参数按行拆分为标准输入', () => {
    const stdin = acm.parseExampleToStdin(
      { input: 'nums = [2,7,11,15], target = 9', output: '[0,1]', explain: '', callArgs: 'nums=[2,7,11,15], target=9', params: ['nums', 'target'] },
      ['nums', 'target'],
    )
    return stdin === '[2,7,11,15]\n9'
  })

  t('acm buildAcmStarter：含 sys.stdin 与 __main__ 且零剧透', () => {
    const code = acm.buildAcmStarter(sampleProblem, ['nums', 'target'])
    return code.includes('import sys') && code.includes('if __name__ == "__main__":') && !code.includes('一句话')
  })

  t('acm judgeAcmCase：精准匹配、空格/空行/无序输出与只运行', () => {
    const ok1 = acm.judgeAcmCase('0 1\n', '0 1', '', '1').ok === true
    const ok2 = acm.judgeAcmCase('line1  \nline2\n', 'line1\nline2', '', '1').ok === true
    const okSpace = acm.judgeAcmCase('0   1', '0 1', '', '1').ok === true
    const okEmpty = acm.judgeAcmCase('\n', '', '', '15', true).ok === true
    const badEmpty = acm.judgeAcmCase('0', '', '', '15', true).ok === false
    const okDeepOrder = acm.judgeAcmCase('-1 0 1\n2 -1 -1', '-1 -1 2\n-1 0 1', '', '15').ok === true
    const err = acm.judgeAcmCase('', '1', 'ZeroDivisionError', '1')
    const unjudged = acm.judgeAcmCase('42\n', '', '', '1')
    return ok1 && ok2 && okSpace && okEmpty && badEmpty && okDeepOrder && err.ok === false && err.reason === 'error' && unjudged.ok === null
  })

  t('acm buildAcmCases & toAcmStatementHtml：优先使用题库真 ACM 字段并改写题面示例', () => {
    const probWithAcm = {
      ...sampleProblem,
      acm: {
        inputSpec: ['数组长度 n', '目标值 target'],
        outputSpec: '空格分隔下标',
        cases: [{ stdin: '4\n2 7 11 15\n9', stdout: '0 1', expectEmpty: false }],
      },
    }
    const built = acm.buildAcmCases(probWithAcm, '')
    const convertedHtml = acm.toAcmStatementHtml(
      '<p>示例</p><pre><strong>输入：</strong>nums = [2,7,11,15], target = 9\n<strong>输出：</strong>[0,1]</pre>',
      probWithAcm.acm.cases,
    )
    return (
      built.length === 1 &&
      built[0].call === '4\n2 7 11 15\n9' &&
      built[0].expected === '0 1' &&
      convertedHtml.includes('4\n2 7 11 15\n9') &&
      !convertedHtml.includes('nums = [2,7,11,15]')
    )
  })

  t('acm read/writePracticeIoMode：读写偏好与默认 core', () => {
    const prev = window.localStorage.getItem('lc.ui.practice.ioMode')
    window.localStorage.removeItem('lc.ui.practice.ioMode')
    const def = acm.readPracticeIoMode()
    acm.writePracticeIoMode('acm')
    const afterAcm = acm.readPracticeIoMode()
    acm.writePracticeIoMode('core')
    const afterCore = acm.readPracticeIoMode()
    if (prev !== null) window.localStorage.setItem('lc.ui.practice.ioMode', prev)
    else window.localStorage.removeItem('lc.ui.practice.ioMode')
    return def === 'core' && afterAcm === 'acm' && afterCore === 'core'
  })

  const mockPool = [
    { ...sampleProblem, no: '1', level: 'Easy', curated: true, hot100: true, inHuaweiList: true, hasStatement: true, paid: false },
    { ...sampleProblem, no: '2', level: 'Medium', curated: true, hot100: true, inHuaweiList: true, hasStatement: true, paid: false },
    { ...sampleProblem, no: '3', level: 'Hard', curated: true, hot100: false, inHuaweiList: true, hasStatement: true, paid: false },
    { ...sampleProblem, no: '4', level: 'Medium', curated: true, hot100: true, inHuaweiList: false, hasStatement: false, paid: false },
    { ...sampleProblem, no: '5', level: 'Easy', curated: true, hot100: true, inHuaweiList: true, hasStatement: true, paid: true },
  ]

  t('examCore filterPoolProblems：过滤会员题与无题面题目', () => {
    const list = examCore.filterPoolProblems(mockPool, 'huawei', ['Easy', 'Medium', 'Hard'])
    return list.map((p) => p.no).join(',') === '1,2,3'
  })

  t('examCore pickExamProblems：配额抽题与全量顺序/乱序', () => {
    const q = examCore.pickExamProblems(mockPool, {
      pool: 'huawei',
      scope: 'random',
      order: 'sequential',
      levels: ['Easy', 'Medium', 'Hard'],
      count: 3,
      quota: { Easy: 1, Medium: 1, Hard: 1 },
      rng: () => 0.1,
    })
    const full = examCore.pickExamProblems(mockPool, {
      pool: 'all',
      scope: 'full',
      order: 'sequential',
      levels: ['Easy', 'Medium', 'Hard'],
      count: 10,
    })
    return q.length === 3 && new Set(q.map((p) => p.no)).size === 3 && full.map((p) => p.no).join(',') === '1,2,3'
  })

  t('examCore resetExamBook & summarizeExam：清空痕迹归零', () => {
    const book = examCore.createExamBook(
      { mode: 'huawei-od', ioMode: 'acm', pool: 'huawei', scope: 'random', order: 'sequential', levels: ['Easy', 'Medium', 'Hard'], timeLimitMin: 150 },
      ['1', '2', '3'],
      1000,
    )
    book.records['1'] = { code: 'x', cases: [], status: 'passed', flagged: true, attempts: 2, timeSpentSec: 30, lastRunPassed: true }
    book.elapsedSec = 120
    book.finishedAt = 2000
    const s1 = examCore.summarizeExam(book)
    const reset = examCore.resetExamBook(book, 3000)
    const s2 = examCore.summarizeExam(reset)
    return s1.passed === 1 && s1.passRate === 33 && reset.elapsedSec === 0 && reset.finishedAt === null && Object.keys(reset.records).length === 0 && s2.passed === 0
  })

  // ---- 华为真题：三连标记 / 全部自主实现 ----
  t('huawei marks：默认全 false，保存后读回一致', () => {
    localStorage.removeItem('lc.huawei.marks.ut-1')
    localStorage.removeItem('lc.huawei.solved.ut-1')
    const a = hw.loadHuaweiMarks('ut-1')
    hw.saveHuaweiMarks('ut-1', { understood: true, ran: true, solo: false })
    const b = hw.loadHuaweiMarks('ut-1')
    localStorage.removeItem('lc.huawei.marks.ut-1')
    localStorage.removeItem('lc.huawei.solved.ut-1')
    return a.understood === false && a.ran === false && a.solo === false && b.understood === true && b.ran === true && b.solo === false
  })

  t('huawei marks：旧 solved 标记迁移为「跑通了」', () => {
    localStorage.removeItem('lc.huawei.marks.ut-2')
    localStorage.setItem('lc.huawei.solved.ut-2', '1')
    const m = hw.loadHuaweiMarks('ut-2')
    localStorage.removeItem('lc.huawei.solved.ut-2')
    return m.ran === true && m.understood === false && m.solo === false
  })

  t('huawei marks：整场全部自主实现才 allSolo', () => {
    hw.saveHuaweiMarks('ut-a', { understood: true, ran: true, solo: true })
    hw.saveHuaweiMarks('ut-b', { understood: true, ran: true, solo: false })
    const one = hw.summarizeHuaweiMarks(['ut-a'])
    const two = hw.summarizeHuaweiMarks(['ut-a', 'ut-b'])
    localStorage.removeItem('lc.huawei.marks.ut-a')
    localStorage.removeItem('lc.huawei.marks.ut-b')
    localStorage.removeItem('lc.huawei.solved.ut-a')
    localStorage.removeItem('lc.huawei.solved.ut-b')
    return one.allSolo === true && two.allSolo === false && two.solo === 1 && two.understood === 2 && two.total === 2
  })

  t('huawei marks：空列表不算 allSolo', () => {
    return hw.summarizeHuaweiMarks([]).allSolo === false
  })

  return JSON.stringify(out)
})()
`

async function main() {
  const devUp = await fetch(`${BASE}/`)
    .then((res) => res.ok)
    .catch(() => false)
  if (!devUp) {
    console.error(`dev server 没起来（${BASE}）。先跑 npm run dev。`)
    process.exit(2)
  }
  const chrome = await ensureChrome()
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
  const target = list.find((item) => item.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  const pending = new Map()
  let seq = 0
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++seq
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: `${BASE}/problems` })
  await sleep(4500)

  const res = await send('Runtime.evaluate', {
    expression: SUITE,
    returnByValue: true,
    awaitPromise: true,
  })
  const raw = res.result?.result?.value
  if (!raw) {
    console.error('断言集没有返回结果：', JSON.stringify(res.result?.exceptionDetails ?? {}).slice(0, 400))
    process.exit(1)
  }
  const items = JSON.parse(raw)
  let failed = 0
  for (const item of items) {
    if (!item.pass) failed += 1
    console.log(`${item.pass ? 'PASS' : 'FAIL'}  ${item.name}${item.detail ? '  ' + item.detail : ''}`)
  }
  console.log(`\n===== ${items.length - failed}/${items.length} 通过 =====`)
  ws.close()
  if (chrome) chrome.kill()
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
