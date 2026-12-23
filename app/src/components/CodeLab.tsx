import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react'
import CodeMirror, { EditorState } from '@uiw/react-codemirror'
import type { BasicSetupOptions, ReactCodeMirrorRef } from '@uiw/react-codemirror'
import { python } from '@codemirror/lang-python'
import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'
import {
  AlertCircle,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  Info,
  Play,
  Plus,
  RotateCcw,
  SquareTerminal,
  Trash2,
  TriangleExclamationPoint,
  Wand2,
  X,
} from 'lucide-react'
import { useProgress } from '../lib/progress'
import { useToast } from '../lib/toast'
import { usePythonRunner } from '../lib/runner'
import { useData } from '../lib/data'
import type {
  CaseResult,
  Problem,
  SessionVar,
  TerminalEntry,
  TestCase,
  TraceOutcome,
} from '../lib/types'
import {
  buildDefaultCases,
  ensureImports,
  tutorialMarkdowns,
} from '../lib/utils'
import { buildStarter, resolveSignature } from '../lib/starter'
import { buildAcmCases, buildAcmStarter, judgeAcmCase } from '../lib/acm'
import type { ExamIoMode } from '../lib/exam-core'
import {
  buildEdgeCases,
  caseCall,
  failReasonText,
  isDataEdgeCase,
  isUntouchedStarter,
  judgeCase,
  mergeEdgeCases,
  outputDiff,
  persistableCases,
  suggestEdgeCases,
} from '../lib/cases'
import { nodeKinds, nodePrelude, wrapNodeCall } from '../lib/nodes'
import { AiReview } from './AiReview'
import { Splitter } from './Splitter'
import { loadUiFlag, loadUiNumber, saveUiFlag, saveUiNumber } from '../lib/ui'
import { outOfConstraintReason, parseConstraints } from '../lib/constraints'
import { useThemeState } from '../lib/theme'
import { MOD_KEY } from '../lib/platform'
import type { CSSProperties } from 'react'
import { Terminal, TracePanel } from './Terminal'
import type { TerminalHandle } from './Terminal'
import { AI_FONT_DEFAULT, readAiFont, useAiSession, writeAiFont } from '../lib/ai'
import {
  PANEL_FONT_DEFAULT,
  PANEL_FONT_MAX,
  PANEL_FONT_MIN,
  panelFontEvent,
  readPanelFont,
  writePanelFont,
} from '../lib/panel-font'
import '../styles/lab-v2.css'

type FontZone = 'editor' | 'cases' | 'console' | 'term' | 'ai'

function detectFontZone(el: HTMLElement | null, activeTab: LabTab): FontZone | null {
  if (!el) return null
  if (el.closest('.ai')) return 'ai'
  if (el.closest('.term')) return 'term'
  if (el.closest('.lab__console')) return 'console'
  if (el.closest('.lab__cases-body')) return 'cases'
  if (el.closest('.lab__cases-head')) return activeTab === 'terminal' ? 'term' : activeTab
  if (el.closest('.lab__editor')) return 'editor'
  return null
}

export interface CodeLabHandle {
  loadCase: (call: string, expected: string) => void
  loadCode: (code: string) => void
  /** 等价于点「运行」：running 时安全重入（内部有 runningRef 守卫），不抛异常 */
  run: () => void
  /** 把焦点送回编辑器（进题自动聚焦、外部「去写代码」按钮都用它） */
  focusEditor: () => void
  /** 清掉上一轮的运行结果（「默写一遍」清回模板时用，别让旧的全绿留在屏幕上） */
  resetRun: () => void
}

/* ==========================================================================
   编辑器字号 · 个人偏好（12–20px）
   --------------------------------------------------------------------------
   存在 lc.ui.editor.font（和进度分开，导出进度不带界面设置）。
   设置弹窗与代码台是两个组件，同一标签页里 storage 事件不会触发，
   所以写字号时用 CustomEvent 广播一次，另一个组件立刻跟上，不需要刷新。
   ========================================================================== */

export const EDITOR_FONT_KEY = 'editor.font'
export const EDITOR_FONT_DEFAULT = 13
export const EDITOR_FONT_MIN = 12
export const EDITOR_FONT_MAX = 20
const EDITOR_FONT_EVENT = 'lc:editor-font'

/** 字号夹到 12–20（存档损坏 / 手改 localStorage 也不让编辑器变成 2px 或 90px） */
export function clampEditorFont(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_FONT_DEFAULT
  return Math.min(EDITOR_FONT_MAX, Math.max(EDITOR_FONT_MIN, Math.round(value)))
}

export function readEditorFont(): number {
  return clampEditorFont(loadUiNumber(EDITOR_FONT_KEY, EDITOR_FONT_DEFAULT))
}

/** 写字号并广播；返回夹过范围之后实际生效的值 */
export function writeEditorFont(value: number): number {
  const next = clampEditorFont(value)
  saveUiNumber(EDITOR_FONT_KEY, next)
  window.dispatchEvent(new CustomEvent<number>(EDITOR_FONT_EVENT, { detail: next }))
  return next
}

/* ==========================================================================
   存档用例的「方法名可能已变」识别
   --------------------------------------------------------------------------
   旧存档里的调用表达式是写死的字符串：题面签名从 solve 改成 trap 之后，
   存档那条 `Solution().solve([])` 首跑必然 AttributeError。
   这里只做「名字对不上」的提示，绝不自动改用户的调用 —— 改不改由用户点按钮决定。
   ========================================================================== */

/** 这些名字不是解题方法（内建函数 / 构造兜底 / 节点工具），别误报 */
const NON_METHOD_CALLS = new Set([
  'print',
  'len',
  'range',
  'int',
  'str',
  'list',
  'dict',
  'set',
  'tuple',
  'bool',
  'float',
  'sorted',
  'sum',
  'min',
  'max',
  'abs',
  'enumerate',
  'zip',
  'map',
  'filter',
  'Solution',
])

/**
 * 从调用表达式里取出被调用的方法名 / 类名：
 *   `Solution().trap([1,2])` → `trap`
 *   `LRUCache(2)`            → `LRUCache`
 *   取不出来（空串、`_build_list(...)` 这类工具）→ null
 */
function calledMethodName(call: string): string | null {
  const text = (call ?? '').trim()
  if (!text) return null
  const method = /^Solution\s*\(\s*\)\s*\.\s*([A-Za-z_]\w*)/.exec(text)
  if (method) return method[1]
  const head = /^([A-Za-z_]\w*)\s*\(/.exec(text)
  return head ? head[1] : null
}

/** 从 Python 的 `'Solution' object has no attribute 'solve'` 里取缺失的属性名 */
function missingAttribute(text: string): string | null {
  const match = /has no attribute '([A-Za-z_]\w*)'/.exec(text ?? '')
  return match ? match[1] : null
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/* ==========================================================================
   编辑器主题 · code 材质（替代 @codemirror/theme-one-dark）
   --------------------------------------------------------------------------
   为什么不用 One Dark：它自带一套紫色关键字 / 绿色字符串和偏蓝灰的底色，
   和本项目的「石墨 + 琥珀」是两套色系，编辑器看起来像外挂进来的第三方控件。
   这里所有颜色都指向 tokens.css 的 --syn-* / --bg-code* / --border-code，
   语法色与页面共用同一个色源，改令牌即可整体换肤。

   关于 CSS 变量：EditorView.theme 与 HighlightStyle 生成的都是普通 CSS 规则
   （StyleModule 注入 <style>），不经过 canvas 测量，浏览器会正常解析 var(--…)，
   所以这里不需要退化成具体色值。

   字号：等宽字体的视觉重量比比例字体轻，同一档在代码区会显小，
   所以令牌里单独给了 --fs-code（13px），不占用正文字号阶梯。
   ========================================================================== */

/**
 * CodeMirror 的 { dark } 标记决定它用哪套**基线主题**：
 * dark 时注入 .ͼ3 .cm-selectionBackground { background: #222 }，
 * 浅色界面下选区就会被涂成深灰（字都看不见）。
 * 所以这里做成函数，主题切换时用 Compartment 重新配置。
 */
export const labTheme = (dark: boolean) =>
  EditorView.theme(
  {
    '&': {
      color: 'var(--text-1)',
      backgroundColor: 'var(--bg-code)',
      fontFamily: 'var(--font-mono)',
      // 基准是 --fs-code（13px）；用户在设置里改过字号时，.lab 上的
      // --lab-code-fs 会以 inline style 覆盖它，这里不用重新配置 Compartment。
      fontSize: 'var(--lab-code-fs, var(--fs-code))',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: '1.65',
    },
    '.cm-content': {
      padding: 'var(--sp-2) 0',
      caretColor: 'var(--accent)',
    },
    '.cm-line': { padding: '0 var(--sp-2) 0 var(--sp-1)' },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent)',
      borderLeftWidth: '2px',
    },
    '.cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'var(--syn-selection)',
    },
    '&.cm-focused .cm-selectionBackground': {
      backgroundColor: 'var(--syn-selection)',
    },
    '.cm-activeLine': { backgroundColor: 'var(--syn-active-line)' },
    '.cm-gutters': {
      backgroundColor: 'var(--bg-code)',
      color: 'var(--syn-gutter)',
      borderRight: '1px solid var(--border-code)',
      fontFamily: 'var(--font-mono)',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      minWidth: 'var(--sp-6)',
      padding: '0 var(--sp-2)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--text-3)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--bg-code-2)',
      border: '1px solid var(--border-code)',
      borderRadius: 'var(--r-xs)',
      color: 'var(--text-3)',
      padding: '0 var(--sp-1)',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'var(--info-wash)',
      color: 'var(--info-text)',
      outline: '1px solid var(--info-line)',
    },
    '.cm-nonmatchingBracket, &.cm-focused .cm-nonmatchingBracket': {
      backgroundColor: 'var(--danger-wash)',
      color: 'var(--danger-text)',
    },
    '.cm-searchMatch': {
      backgroundColor: 'var(--accent-wash)',
      outline: '1px solid var(--accent-line)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'var(--accent-wash-strong)',
    },
    '.cm-selectionMatch': { backgroundColor: 'var(--info-wash)' },
    '.cm-panels': {
      backgroundColor: 'var(--bg-code-2)',
      color: 'var(--text-2)',
      borderColor: 'var(--border-code)',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border-code)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border-code)' },
    '.cm-textfield': {
      backgroundColor: 'var(--bg-code)',
      border: '1px solid var(--border-default)',
      borderRadius: 'var(--r-xs)',
      color: 'var(--text-1)',
      fontFamily: 'var(--font-mono)',
      fontSize: 'var(--fs-xs)',
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--bg-code-3)',
      border: '1px solid var(--border-code)',
      borderRadius: 'var(--r-xs)',
      color: 'var(--text-2)',
      fontSize: 'var(--fs-xs)',
    },
    '.cm-tooltip': {
      backgroundColor: 'var(--bg-surface-2)',
      border: '1px solid var(--border-default)',
      borderRadius: 'var(--r-sm)',
      color: 'var(--text-1)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': {
      fontFamily: 'var(--font-mono)',
      fontSize: 'var(--fs-sm)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--accent-wash)',
      color: 'var(--text-1)',
    },
    '.cm-placeholder': { color: 'var(--text-3)' },
  },
  { dark },
)

/** 语法色映射：只认 tokens.css 第 3.6 节那套 --syn-*，不用第三方主题原色 */
const labHighlight = HighlightStyle.define([
  { tag: t.keyword, color: 'var(--syn-keyword)' },
  {
    tag: [t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword],
    color: 'var(--syn-keyword)',
  },
  { tag: t.self, color: 'var(--syn-keyword)' },
  { tag: [t.string, t.special(t.string), t.docString], color: 'var(--syn-string)' },
  { tag: [t.regexp, t.escape], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: 'var(--syn-number)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--syn-comment)' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName)],
    color: 'var(--syn-function)',
  },
  {
    tag: [t.definition(t.variableName), t.definition(t.propertyName)],
    color: 'var(--syn-function)',
  },
  { tag: [t.typeName, t.className, t.namespace, t.tagName], color: 'var(--syn-type)' },
  { tag: [t.variableName, t.propertyName], color: 'var(--syn-variable)' },
  { tag: [t.operator, t.derefOperator], color: 'var(--syn-operator)' },
  {
    tag: [
      t.punctuation,
      t.separator,
      t.bracket,
      t.angleBracket,
      t.squareBracket,
      t.paren,
      t.brace,
    ],
    color: 'var(--syn-punct)',
  },
  { tag: [t.meta, t.processingInstruction], color: 'var(--syn-comment)' },
  { tag: t.invalid, color: 'var(--syn-invalid)' },
  { tag: t.strong, fontWeight: '600' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.link, color: 'var(--syn-keyword)', textDecoration: 'underline' },
])

/** 静态部分（语法高亮不随主题变，颜色都走 var(--syn-*)） */
export const labStaticTheme = [syntaxHighlighting(labHighlight)]

/**
 * 搜索 / 跳行面板的中文文案。
 * @codemirror/search 自带的短语是英文（Find / next / replace all），
 * 在全中文界面里突然冒出一块英文很扎眼；用 EditorState.phrases 覆盖即可，
 * 不需要引第三方本地化包。
 */
export const labPhrases = EditorState.phrases.of({
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  'match case': '区分大小写',
  'by word': '全词匹配',
  regexp: '正则',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭',
  'current match': '当前匹配',
  'replaced $ matches': '已替换 $ 处',
  'replaced match on line $': '已替换第 $ 行的匹配',
  'on line': '在第',
  'Go to line': '跳到行',
  go: '跳转',
})

type LabTab = 'cases' | 'console' | 'terminal' | 'ai'

let entrySeq = 0
function makeEntry(kind: TerminalEntry['kind'], text: string, ms?: number): TerminalEntry {
  entrySeq += 1
  return { id: `e${entrySeq}`, kind, text, ms }
}

/**
 * 边界用例折叠条是否展开：只记在模块作用域里，本次会话内换题 / 重挂载都保留，
 * 但刷新页面就回到默认折叠（不需要写进 progress）。
 */
let edgeOpenMemory = false

export interface CodeLabExamAdapter {
  /** 考试本内隔离的初始代码（为空则回落到干净初始模板，绝不读 progress） */
  initialCode?: string
  /** 考试本内隔离的用例（为空则从官方示例生成，绝不读 progress） */
  initialCases?: TestCase[]
  /** 答题模式：核心代码（LeetCode）或 ACM（stdin/stdout） */
  ioMode?: ExamIoMode
  /** 题面分片里的 sampleTestCase（ACM 模式兜底） */
  sampleTestCase?: string
  onSaveCode: (code: string, isStarter: boolean) => void
  onSaveCases: (cases: TestCase[]) => void
  onRecordRun?: (passed: boolean | null, ms: number) => void
  hideAi?: boolean
  hideEdgeCases?: boolean
  /** 考试模式彻底不提供代码模板，编辑器初始完全空白 */
  blankStarter?: boolean
}

export const CodeLab = forwardRef<
  CodeLabHandle,
  {
    problem: Problem
    onRun?: (passed: boolean) => void
    exam?: CodeLabExamAdapter
    /** 题库练习时的模式覆盖：核心代码或 ACM */
    ioMode?: ExamIoMode
    /** 题面分片里的 sampleTestCase（练习 ACM 模式兜底） */
    sampleTestCase?: string
  }
>(function CodeLab({ problem, onRun, exam, ioMode: propIoMode, sampleTestCase }, ref) {
  const progress = useProgress()
  const { toast } = useToast()
  // 编辑器要知道当前是深色还是浅色：CodeMirror 的基线主题（选区底色等）跟着它走
  const { resolved: resolvedTheme } = useThemeState()
  const editorTheme = useMemo(() => labTheme(resolvedTheme === 'dark'), [resolvedTheme])

  /**
   * 编辑器扩展必须是**稳定引用**。
   * @uiw/react-codemirror 在 `extensions` / `basicSetup` / `onChange` 的引用变化时会
   * dispatch `StateEffect.reconfigure`，而 ProblemDetail 每秒重渲染一次（计时器）——
   * 以前这三个都是行内字面量，等于每秒把编辑器重新配置一遍：Ctrl+F 打开的搜索面板
   * 一秒内就被清掉、补全弹层也被关掉。memo 住之后重新配置只在主题变化时发生。
   */
  const editorExtensions = useMemo(
    () => [
      python(),
      editorTheme,
      labPhrases,
      ...labStaticTheme,
      // 1366×768 笔记本上代码区只有 ~480px，`def twoSum(self, nums: List[int], target: int) -> List[int]:`
      // 会被横向截断（初学者/专家画像都实测到，必须横向滚动才看得全函数签名）。
      // 自动换行比截断好：LeetCode 的解法行本来就短，长注释折行也不影响阅读。
      EditorView.lineWrapping,
    ],
    [editorTheme],
  )
  const editorBasicSetup = useMemo<BasicSetupOptions>(
    () => ({
      foldGutter: false,
      highlightActiveLine: true,
      autocompletion: true,
      bracketMatching: true,
      closeBrackets: true,
      indentOnInput: true,
      // Python 缩进是 4 空格（basicSetup 默认 2）：这一项等价于 indentUnit.of('    ')，
      // 回车 / 自动缩进 / Tab 全都跟着它走（专家画像 F6）。
      tabSize: 4,
    }),
    [],
  )
  const handleEditorChange = useCallback((value: string) => setCode(value), [])
  const { byDoc } = useData()
  const isExam = Boolean(exam)
  const ioMode: ExamIoMode = exam?.ioMode ?? propIoMode ?? 'core'
  const isAcm = ioMode === 'acm'
  const blankStarter = Boolean(exam?.blankStarter)
  const effectiveSample = exam?.sampleTestCase ?? sampleTestCase ?? ''
  const state = progress.stateOf(problem.no)
  const practiceCode = isAcm ? (state.acmCode ?? '') : state.code
  const practiceCases = isAcm ? (state.acmCases ?? []) : (state.cases ?? [])
  const savePracticeCode = isAcm ? progress.saveAcmCode : progress.saveCode
  const savePracticeCases = isAcm ? progress.saveAcmCases : progress.saveCases

  const markdowns = useMemo(() => tutorialMarkdowns(problem, byDoc), [problem, byDoc])
  const signature = useMemo(
    () => resolveSignature(problem, markdowns),
    [problem, markdowns],
  )
  const starter = useMemo(() => {
    if (blankStarter) return ''
    return isAcm
      ? buildAcmStarter(problem, problem.params)
      : buildStarter(problem, markdowns, isExam ? { examMode: true } : undefined)
  }, [problem, markdowns, isAcm, isExam, blankStarter])

  /**
   * 判题用的返回类型：优先题面分片带进来的 LeetCode 类型名（problem.returnType），
   * 拿不到就退回签名里的 Python 标注。两边都没有就不做类型检查。
   */
  const judgeReturnType = useMemo(
    () => problem.returnType || signature.returns || '',
    [problem.returnType, signature.returns],
  )

  // 链表 / 树题：把示例里的数组实参包成节点，返回的节点再还原成数组，才能按字面比对
  const kinds = useMemo(() => nodeKinds(problem, signature), [problem, signature])
  const prelude = useMemo(() => nodePrelude(kinds), [kinds])
  const wrapCall = useCallback(
    (call: string) => wrapNodeCall(problem, signature, call),
    [problem, signature],
  )

  const defaultCall = useCallback(() => {
    const name = signature.method
    // 设计题的「方法名」其实是类名，直接 new 出来才对
    if (/^[A-Z]/.test(name)) return `${name}()`
    if (!name || name === '__init__') return 'Solution()'
    return `Solution().${name}()`
  }, [signature.method])

  // 设计题（LRU 缓存、最小栈、Trie…）没有 `Solution.xxx` 可以单次调用，
  // 用终端一步步敲才是正解，所以这里只给一条构造调用、且不设期望值，避免误判 FAIL
  const isDesign = /^[A-Z]/.test(signature.method) || signature.method === '__init__'

  /**
   * 预填用例：调用表达式交给 cases.caseCall 生成（按真实形参名对齐、丢掉非法实参），
   * 生成不出来就留空，让占位提示引导用户自己填，而不是塞一条必然 TypeError 的调用。
   * 这里只产出「官方示例」那一部分；边界用例由 buildEdgeCases 在渲染时追加，
   * 并且不进用户存档（数据更新后自动跟着变）。
   */
  const buildCases = useCallback((): TestCase[] => {
    if (isAcm) {
      return buildAcmCases(problem, effectiveSample)
    }
    if (isDesign) {
      return [{ id: 'case-1', call: defaultCall(), expected: '', kind: 'example' }]
    }
    return buildDefaultCases(problem).map((item, index) => {
      const example = problem.examples[index]
      const call = example ? caseCall(problem, example, signature) : ''
      return {
        ...item,
        call,
        expected: call ? item.expected : '',
        kind: 'example' as const,
      }
    })
  }, [problem, signature, isDesign, defaultCall, isAcm, effectiveSample])

  /**
   * 数据侧生成的边界用例：每次挂载都从题面分片重建，不写进存档。
   *
   * 再用题面「提示」里的约束过一遍：`2 <= nums.length <= 10^4` 的题不该塞空列表。
   * 越界的收进 `edgeOutOfScope`，默认**不跑**（画像原话：输入空列表会打断专注），
   * 想看的人可以在边界折叠条里点开。解析不出约束时 rules 为空，行为与以前完全一致。
   */
  const constraintRules = useMemo(
    () => parseConstraints(problem.statementHtml ?? '', problem.paramTypes ?? []),
    [problem.statementHtml, problem.paramTypes],
  )
  const { edgeInScope, edgeOutOfScope } = useMemo(() => {
    if (exam?.hideEdgeCases || isAcm) {
      return { edgeInScope: [] as TestCase[], edgeOutOfScope: [] as TestCase[] }
    }
    const all = buildEdgeCases(problem)
    if (!constraintRules.length) return { edgeInScope: all, edgeOutOfScope: [] as TestCase[] }
    const inScope: TestCase[] = []
    const outOfScope: TestCase[] = []
    for (const item of all) {
      const why = outOfConstraintReason(item.call, constraintRules)
      if (why) outOfScope.push({ ...item, outOfConstraint: true, outOfConstraintWhy: why })
      else inScope.push(item)
    }
    return { edgeInScope: inScope, edgeOutOfScope: outOfScope }
  }, [problem, constraintRules, exam?.hideEdgeCases, isAcm])
  /** 是否把「超出题面约束」的用例也放进用例列表（默认不放，按题记住） */
  const [includeOutOfScope, setIncludeOutOfScope] = useState(
    () => loadUiFlag(`lab.edge.outOfScope.${problem.no}`),
  )
  const visibleDataEdgeCases = useMemo(
    () => (includeOutOfScope ? [...edgeInScope, ...edgeOutOfScope] : edgeInScope),
    [includeOutOfScope, edgeInScope, edgeOutOfScope],
  )

  const [code, setCode] = useState(() =>
    isExam ? exam?.initialCode ?? starter : practiceCode || starter,
  )
  const [cases, setCases] = useState<TestCase[]>(() => {
    if (isExam) {
      const savedExamCases = exam?.initialCases ?? []
      return savedExamCases.length ? savedExamCases : buildCases()
    }
    // 旧版本/手工导入的进度可能没有 cases 字段，兜底成空数组，别让整页白屏
    const base = practiceCases.length ? practiceCases : buildCases()
    return mergeEdgeCases(base, visibleDataEdgeCases)
  })
  const [results, setResults] = useState<Record<string, CaseResult>>({})
  /** 运行结果反馈：pass 成功形变 / fail 抖两下 */
  const [outcome, setOutcome] = useState<'pass' | 'fail' | null>(null)
  /**
   * 「第三态」：代码还是初始模板。命中时不判失败、不出红，用例全部 ok = null。
   * 一旦动代码就撤掉（下面有个只依赖 code 的 effect）。
   */
  const [untouched, setUntouched] = useState(false)
  /** 边界用例折叠条（默认收起，展开状态记在 edgeOpenMemory 里） */
  const [edgeOpen, setEdgeOpen] = useState(() => edgeOpenMemory)
  /** 控制台里的边界明细默认收起，每次看控制台重新折起来 */
  const [consoleEdgeOpen, setConsoleEdgeOpen] = useState(false)
  const [tab, setTab] = useState<LabTab>('cases')
  const [running, setRunning] = useState(false)
  /**
   * 首次运行要下载 Pyodide（约 10MB，5–13 秒）：从点下「运行」到运行时真正就绪这段，
   * 按钮和状态徽章必须立刻变成「加载中」，否则用户以为按钮坏了会再点一次（初学者画像 F8）。
   */
  const [booting, setBooting] = useState(false)
  /** 编辑器字号（12–20px，Ctrl+= / Ctrl+- / Ctrl+0 与设置弹窗共用一份偏好） */
  const [fontSize, setFontSize] = useState(readEditorFont)
  const [casesFont, setCasesFont] = useState(() => readPanelFont('cases'))
  const [consoleFont, setConsoleFont] = useState(() => readPanelFont('console'))

  // 编辑器 / 用例区上下分栏（拖动或双击复位）
  const rootRef = useRef<HTMLDivElement>(null)
  // 默认高度按视口给：1366×768 的笔记本上 46% 会把编辑器压到 14 行，短屏降到 40%
  const defaultCasesPct = typeof window !== 'undefined' && window.innerHeight < 820 ? 26 : 46
  const [casesPct, setCasesPct] = useState(() => loadUiNumber('lab.cases', defaultCasesPct))
  const resizeCases = (clientY: number) => {
    const el = rootRef.current
    if (!el) return
    if (clientY < 0) {
      setCasesPct(defaultCasesPct)
      saveUiNumber('lab.cases', defaultCasesPct)
      return
    }
    const rect = el.getBoundingClientRect()
    if (rect.height < 10) return
    const height = Math.max(160, Math.min(rect.height * 0.75, rect.bottom - clientY))
    const pct = Math.round((height / rect.height) * 1000) / 10
    setCasesPct(pct)
    saveUiNumber('lab.cases', pct)
  }
  const [entries, setEntries] = useState<TerminalEntry[]>([])
  const [vars, setVars] = useState<SessionVar[]>([])
  const [termBusy, setTermBusy] = useState(false)
  const [trace, setTrace] = useState<TraceOutcome | null>(null)
  const [tracing, setTracing] = useState(false)

  const ai = useAiSession(problem.no)
  const {
    runCases,
    runAcmCases,
    exec,
    inspect,
    resetSession,
    trace: runTrace,
    status,
    error,
    reset,
  } = usePythonRunner()

  const sessionId = isExam
    ? `exam-${problem.no}-${ioMode}`
    : isAcm
      ? `acm-${problem.no}`
      : problem.no
  const sessionReadyRef = useRef(false)
  const terminalRef = useRef<TerminalHandle>(null)
  /** 模板态提示后把焦点送回编辑器（CodeMirror 的实例挂在 ref.view 上） */
  const editorRef = useRef<ReactCodeMirrorRef>(null)
  const codeRef = useRef(code)
  codeRef.current = code
  const casesRef = useRef(cases)
  casesRef.current = cases
  const saveCodeOnUnmount = (nextCode: string) => {
    if (exam) {
      const baseline = exam.initialCode ?? starter
      if (nextCode === baseline && !exam.initialCode) return
      exam.onSaveCode(nextCode, isUntouchedStarter(nextCode, starter))
    } else {
      savePracticeCode(problem.no, nextCode)
    }
  }
  const saveCodeRef = useRef(saveCodeOnUnmount)
  saveCodeRef.current = saveCodeOnUnmount
  const runningRef = useRef(running)
  runningRef.current = running
  const untouchedRef = useRef(untouched)
  untouchedRef.current = untouched
  /** 「运行」的稳定入口：键盘 Ctrl+Enter 和 imperative handle 都走它 */
  const runRef = useRef<() => void>(() => {})
  /** 字号快捷键的稳定入口（window 监听只挂一次，不跟着 render 重建） */
  const fontRef = useRef({
    bump: (_delta: number, _zone?: FontZone, _silent?: boolean) => {},
    reset: (_zone?: FontZone) => {},
  })
  const tabRef = useRef<LabTab>(tab)
  useEffect(() => {
    tabRef.current = tab
  }, [tab])
  const wheelAccumRef = useRef<{ zone: FontZone | ''; sum: number; at: number }>({
    zone: '',
    sum: 0,
    at: 0,
  })

  /**
   * 把焦点送回编辑器。CodeMirror 的 view 要等一帧才挂上，
   * 所以挂载后调用时做几次重试，而不是 setTimeout 一次赌运气。
   */
  const focusEditorNow = useCallback((attempt = 0) => {
    const view = editorRef.current?.view
    if (view) {
      view.focus()
      return
    }
    if (attempt < 10) window.setTimeout(() => focusEditorNow(attempt + 1), 60)
  }, [])

  const pushEntries = useCallback((...items: TerminalEntry[]) => {
    if (!items.length) return
    // 长会话只留最近 500 条，避免终端把 DOM 撑爆
    setEntries((prev) => [...prev, ...items].slice(-500))
  }, [])

  useEffect(() => {
    // 只存官方示例 + 用户自己加的用例；数据边界用例每次打开都重建
    if (exam) {
      if (!exam.initialCases?.length) exam.onSaveCases(persistableCases(cases))
      return
    }
    if (!practiceCases.length) savePracticeCases(problem.no, persistableCases(cases))
    // 只在首次挂载时补写默认用例
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * 字号偏好：设置弹窗改了字号会广播 CustomEvent，这里接住并同步。
   * 只读 localStorage 不够 —— 同一标签页里改完设置，本组件不会重新挂载。
   */
  useEffect(() => {
    const onFont = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      setFontSize(typeof detail === 'number' ? clampEditorFont(detail) : readEditorFont())
    }
    const casesEv = panelFontEvent('cases')
    const consoleEv = panelFontEvent('console')
    const onCasesFont = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      setCasesFont(typeof detail === 'number' ? detail : readPanelFont('cases'))
    }
    const onConsoleFont = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail
      setConsoleFont(typeof detail === 'number' ? detail : readPanelFont('console'))
    }
    window.addEventListener(EDITOR_FONT_EVENT, onFont)
    window.addEventListener(casesEv, onCasesFont)
    window.addEventListener(consoleEv, onConsoleFont)
    return () => {
      window.removeEventListener(EDITOR_FONT_EVENT, onFont)
      window.removeEventListener(casesEv, onCasesFont)
      window.removeEventListener(consoleEv, onConsoleFont)
    }
  }, [])

  // 字号变了要让 CodeMirror 重新量行高（光标 / 折叠 / 滚动位置都按行高算），
  // 否则改完字号要等下一次输入才对得齐。
  useEffect(() => {
    editorRef.current?.view?.requestMeasure()
  }, [fontSize])

  /**
   * 进题后自动聚焦编辑器（专家画像 F5：不点编辑器直接敲字就该进代码）。
   * 只在焦点还在 body 上时抢：用户已经在搜索框 / 笔记里打字时不打断他。
   */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const active = document.activeElement
      const idle =
        !active || active === document.body || active === document.documentElement
      if (!idle) return
      focusEditorNow()
    }, 80)
    return () => window.clearTimeout(timer)
  }, [problem.no, focusEditorNow])

  const savedCodeBaseline = isExam ? exam?.initialCode ?? starter : practiceCode
  useEffect(() => {
    if (code === savedCodeBaseline) return
    const timer = window.setTimeout(() => {
      if (exam) exam.onSaveCode(code, isUntouchedStarter(code, starter))
      else savePracticeCode(problem.no, code)
    }, 450)
    return () => window.clearTimeout(timer)
  }, [code, problem.no, savePracticeCode, savedCodeBaseline, exam, starter])

  // 一动代码就撤掉「还没开始写」的提示，连同那批占位结果（ok 全是 null，是上一次模板运行的快照）。
  // 只依赖 code：untouched 自己变 true 时不能触发，否则刚跑完就被清掉。
  useEffect(() => {
    if (!untouchedRef.current) return
    setUntouched(false)
    setResults({})
  }, [code])

  const toggleEdgeOpen = () => {
    setEdgeOpen((prev) => {
      edgeOpenMemory = !prev
      return edgeOpenMemory
    })
  }

  useEffect(() => {
    return () => {
      saveCodeRef.current(codeRef.current)
    }
  }, [problem.no])

  const persistCases = (next: TestCase[]) => {
    setCases(next)
    // 数据边界用例不进存档：否则数据侧下次更新边界用例，用户存档里的旧版本会串味
    const cleaned = persistableCases(next)
    if (exam) exam.onSaveCases(cleaned)
    else savePracticeCases(problem.no, cleaned)
  }

  /** 用一组「存档层」的用例重置列表，边界用例再合并回末尾（「示例」按钮走这条） */
  const resetToBaseCases = (base: TestCase[]) => {
    persistCases(mergeEdgeCases(base, visibleDataEdgeCases))
  }

  /**
   * 显示 / 隐藏「超出题面约束」的用例。
   * 打开时它们也会进用例列表并参与运行，但判题按软失败处理（输入本身不合法，不能算你没写对）。
   */
  const toggleOutOfScope = () => {
    const next = !includeOutOfScope
    setIncludeOutOfScope(next)
    saveUiFlag(`lab.edge.outOfScope.${problem.no}`, next)
    const saved = exam ? (exam.initialCases ?? []) : (progress.stateOf(problem.no).cases ?? [])
    const base = saved.length ? saved : buildCases()
    const merged = mergeEdgeCases(base, next ? [...edgeInScope, ...edgeOutOfScope] : edgeInScope)
    setCases(merged)
    setResults({})
    if (next) setEdgeOpen(true)
  }

  const addCase = (call = '', expected = '') => {
    const next = [
      ...casesRef.current,
      {
        id: `case-${Date.now()}-${casesRef.current.length}`,
        call: call || (isAcm ? '' : defaultCall()),
        expected,
        // 自造用例单独记一类：统计里不能再算进「官方示例」（专家画像 F12）
        kind: 'mine' as const,
      },
    ]
    persistCases(next)
    setTab('cases')
  }

  const addEdgeCases = () => {
    const suggestions = suggestEdgeCases(problem, signature)
    if (!suggestions.length) {
      toast('这道题自动推不出安全的边界用例，手动加一条吧')
      return
    }
    const existing = new Set(casesRef.current.map((item) => item.call))
    const fresh = suggestions
      .filter((item) => !existing.has(item.call))
      .map((item, index) => ({
        id: `edge-${Date.now()}-${index}`,
        call: item.call,
        expected: item.expected,
        kind: 'edge' as const,
      }))
    if (!fresh.length) {
      toast('建议的边界用例已经在列表里了')
      setTab('cases')
      return
    }
    persistCases([...casesRef.current, ...fresh])
    setTab('cases')
    toast(`加了 ${fresh.length} 条边界用例，期望值留空，先看输出`, 'success')
  }

  const loadCode = useCallback(
    (next: string) => {
      // 参考代码常省略 import / 节点定义，补齐后再进编辑器，点运行就能跑
      const prepared = ensureImports(next)
      setCode(prepared)
      if (exam) exam.onSaveCode(prepared, isUntouchedStarter(prepared, starter))
      else savePracticeCode(problem.no, prepared)
      // 换了一份代码，之前跑出来的会话（已导入的 Solution）就过期了，下次运行重新导入
      sessionReadyRef.current = false
      // 等 React 把新内容送进 CodeMirror 再滚回顶部并聚焦，否则滚的是旧文档
      window.requestAnimationFrame(() => {
        const view = editorRef.current?.view
        if (!view) return
        view.dispatch({
          selection: { anchor: 0 },
          scrollIntoView: true,
        })
        view.scrollDOM.scrollTop = 0
        view.focus()
      })
      toast('已载入，点运行试试', 'success')
    },
    [problem.no, savePracticeCode, toast, exam, starter],
  )

  /** 给自造用例起名 / 改名（空名字等于没名字，不占地方） */
  const renameCase = (id: string, name: string) => {
    const trimmed = name.trim()
    persistCases(
      casesRef.current.map((item) => (item.id === id ? { ...item, name: trimmed } : item)),
    )
  }

  /**
   * 存档用例的方法名和当前签名对不上（题面签名改过、或从别的题导进来的）：
   * 首跑必然 AttributeError，所以提前在卡片上标黄，并给一个「改成当前签名」的按钮。
   * 只提示、不自动改 —— 用户可能就是想调别的函数。
   */
  const methodMismatches = useMemo(() => {
    if (isAcm) return []
    const expected = signature.method
    if (!expected || expected === '__init__') return []
    const out: { id: string; found: string }[] = []
    for (const item of cases) {
      const found = calledMethodName(item.call)
      if (!found || found === expected) continue
      if (found.startsWith('_') || NON_METHOD_CALLS.has(found)) continue
      out.push({ id: item.id, found })
    }
    return out
  }, [cases, signature.method, isAcm])

  const mismatchById = useMemo(
    () => new Map(methodMismatches.map((entry) => [entry.id, entry.found])),
    [methodMismatches],
  )

  /** 汇总条上要念出来的旧方法名（去重后按顿号连起来） */
  const mismatchNames = useMemo(
    () => [...new Set(methodMismatches.map((entry) => entry.found))].join('、'),
    [methodMismatches],
  )

  /** 把一条用例的调用名换成当前签名的方法名（`Solution().solve(` → `Solution().trap(`） */
  const fixCaseMethod = (id: string, found: string) => {
    const expected = signature.method
    if (!expected) return
    const pattern = escapeRegExp(found)
    persistCases(
      casesRef.current.map((item) => {
        if (item.id !== id) return item
        const call = item.call
          .replace(new RegExp(`(\\.\\s*)${pattern}(\\s*\\()`), `$1${expected}$2`)
          .replace(new RegExp(`^\\s*${pattern}(\\s*\\()`), `${expected}$1`)
        return { ...item, call }
      }),
    )
    toast(`已把调用改成 ${expected}，再跑一次`, 'success')
  }

  const bumpFont = useCallback(
    (delta: number, zone: FontZone = 'editor', silent = false) => {
      if (zone === 'ai') {
        const next = writeAiFont(readAiFont() + delta)
        if (!silent) toast(`AI 解析字号 ${next}px`)
        return
      }
      if (zone === 'cases' || zone === 'console' || zone === 'term') {
        const next = writePanelFont(zone, readPanelFont(zone) + delta)
        if (zone === 'cases') setCasesFont(next)
        if (zone === 'console') setConsoleFont(next)
        if (!silent) toast(`${zone === 'cases' ? '用例' : zone === 'console' ? '控制台' : '终端'}字号 ${next}px`)
        return
      }
      const next = writeEditorFont(readEditorFont() + delta)
      setFontSize(next)
      if (!silent) toast(`编辑器字号 ${next}px`)
    },
    [toast],
  )

  const resetFont = useCallback(
    (zone: FontZone = 'editor') => {
      if (zone === 'ai') {
        writeAiFont(AI_FONT_DEFAULT)
        toast(`AI 解析字号已复位 ${AI_FONT_DEFAULT}px`)
        return
      }
      if (zone === 'cases' || zone === 'console' || zone === 'term') {
        const next = writePanelFont(zone, PANEL_FONT_DEFAULT)
        if (zone === 'cases') setCasesFont(next)
        if (zone === 'console') setConsoleFont(next)
        toast(`${zone === 'cases' ? '用例' : zone === 'console' ? '控制台' : '终端'}字号已复位 ${PANEL_FONT_DEFAULT}px`)
        return
      }
      const next = writeEditorFont(EDITOR_FONT_DEFAULT)
      setFontSize(next)
      toast(`编辑器字号已复位 ${EDITOR_FONT_DEFAULT}px`)
    },
    [toast],
  )

  useEffect(() => {
    fontRef.current = { bump: bumpFont, reset: resetFont }
  }, [bumpFont, resetFont])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.deltaY === 0) return
      const zone = detectFontZone(event.target as HTMLElement | null, tabRef.current)
      if (!zone) return
      event.preventDefault()
      const now = performance.now()
      const acc = wheelAccumRef.current
      if (
        acc.zone !== zone ||
        now - acc.at > 260 ||
        (acc.sum !== 0 && Math.sign(acc.sum) !== Math.sign(event.deltaY))
      ) {
        acc.zone = zone
        acc.sum = 0
      }
      acc.at = now
      acc.sum += event.deltaY
      if (Math.abs(acc.sum) < 40) return
      const step = acc.sum < 0 ? 1 : -1
      acc.sum = 0
      fontRef.current.bump(step, zone, true)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const runAll = async () => {
    if (runningRef.current) return
    if (!cases.length) {
      toast('先添加一个测试用例', 'error')
      return
    }
    /**
     * 第三态：模板一个字没写就点运行。
     * 不跑引擎、不判失败、不出红 —— 用例全部 ok = null，只给一条中性提示并把焦点送回编辑器。
     * 也绝不调 progress.recordRun：模板运行计入「今日运行」会污染热力图和尝试数。
     */
    if (isUntouchedStarter(code, starter)) {
      setUntouched(true)
      setOutcome(null)
      setTrace(null)
      setVars([])
      setResults(
        cases.reduce<Record<string, CaseResult>>((acc, item) => {
          acc[item.id] = {
            ok: null,
            repr: '',
            expected: item.expected,
            stdout: '',
            stderr: '',
            error: '',
            ms: 0,
          }
          return acc
        }, {}),
      )
      // 不切 tab：停在用户正在看的那一页（用例 tab 会显示中性提示，控制台也有自己的文案）
      toast(blankStarter ? '代码为空，请先编写完整实现再运行' : '模板还没改，先写实现再运行')
      focusEditorNow()
      return
    }
    setUntouched(false)
    setRunning(true)
    // 冷启动（运行时还没就绪）时先亮出「加载 Python…」，不等 status 变成 loading
    if (status !== 'ready') setBooting(true)
    setOutcome(null)
    setResults({})
    setTrace(null)
    const started = Date.now()
    try {
      const outcome = isAcm
        ? await runAcmCases(
            code,
            cases.map((item) => ({ id: item.id, stdin: item.call })),
            sessionId,
          )
        : await runCases(
            code,
            cases.map((item) => ({ id: item.id, call: wrapCall(item.call) })),
            sessionId,
            prelude,
          )
      const next: Record<string, CaseResult> = {}
      outcome.cases.forEach((item) => {
        const source = cases.find((entry) => entry.id === item.id)
        const expected = source?.expected ?? ''
        // 判题规则：ACM 模式按 stdout 比对，核心代码模式走 cases.judgeCase
        const verdict = isAcm
          ? judgeAcmCase(item.stdout, expected, item.error, problem.no, source?.expectEmpty === true)
          : judgeCase({
              call: source?.call ?? '',
              expected,
              repr: item.repr,
              error: item.error,
              // 设计题只给一条构造调用（`LRUCache(2)`），返回值是实例，类型检查没有意义
              returnType: isDesign ? '' : judgeReturnType,
              inPlace: Boolean(problem.inPlace),
              kind: source?.kind === 'edge' ? 'edge' : 'example',
              problemNo: problem.no,
              extreme: source?.extreme === true,
              outOfConstraint: source?.outOfConstraint === true,
            })
        next[item.id] = {
          ok: verdict.ok,
          soft: verdict.soft,
          orderFree: verdict.orderFree,
          reason: verdict.reason,
          repr: isAcm ? item.stdout.trim() : item.repr,
          expected,
          stdout: item.stdout,
          stderr: item.stderr,
          error: item.error,
          ms: item.ms,
        }
      })
      setResults(next)
      setVars(outcome.vars ?? [])
      sessionReadyRef.current = true
      const judged = Object.values(next).filter((item) => item.ok !== null)
      const allPassed = judged.length > 0 && judged.every((item) => item.ok === true)
      // 边界用例的「与参考解不一致」是软失败（参考解和期望值同源，实测 3.61% 不一致，
      // 74% 来自越界输入）：只提示，不拦通过 —— 否则所有写了防御 guard 的正确解永远拿不到通过。
      // 硬失败（官方示例不符 / 边界用例真的抛异常）才算这次没过。
      const softTotal = Object.values(next).filter((item) => item.ok === false && item.soft).length
      const hardTotal = Object.values(next).filter((item) => item.ok === false && !item.soft).length
      // 一条都没判（全是「只运行不判定」）时不能算「通过」，也不能算「失败」——
      // 传 null 让记录里显示「未判定」，不污染 passes 和全过率。
      const passedOrNull: boolean | null = !judged.length ? null : hardTotal ? false : true
      const edgeRan = cases.filter((item) => item.kind === 'edge' && next[item.id]).length
      const edgeBad = cases.filter(
        (item) => item.kind === 'edge' && next[item.id]?.ok === false && !next[item.id]?.soft,
      ).length
      const edgeSoft = cases.filter(
        (item) => item.kind === 'edge' && next[item.id]?.ok === false && next[item.id]?.soft,
      ).length
      pushEntries(
        makeEntry(
          'meta',
          `运行 ${outcome.cases.length} 个用例（含 ${edgeRan} 条边界用例${
            edgeBad ? `，其中 ${edgeBad} 条失败` : ''
          }${edgeSoft ? `，${edgeSoft} 条与参考解不一致` : ''}） · ${
            Date.now() - started
          }ms · 会话里已有 ${outcome.vars?.length ?? 0} 个变量，可以在终端里继续查`,
        ),
      )
      if (exam) {
        exam.onSaveCode(code, isUntouchedStarter(code, starter))
        exam.onRecordRun?.(passedOrNull, Date.now() - started)
      } else {
        progress.recordRun(problem.no, passedOrNull, Date.now() - started)
      }
      if (judged.length) {
        setOutcome(hardTotal ? 'fail' : softTotal ? null : allPassed ? 'pass' : 'fail')
        window.setTimeout(() => setOutcome(null), 1500)
      }
      // toast 的优先级：官方示例 / 自造用例的硬失败最重要（那是真错），
      // 边界硬失败次之，边界软失败只提示。以前只有边界分支，官方示例挂了反而不吭声（画像实测）。
      const exampleHard = Object.entries(next).filter(([id, item]) => {
        const source = cases.find((entry) => entry.id === id)
        return item.ok === false && !item.soft && source?.kind !== 'edge'
      }).length
      if (allPassed && !softTotal) toast('全部用例通过', 'success')
      else if (exampleHard) toast(`有 ${exampleHard} 条用例没通过，看「用例」里的期望与实际`, 'error')
      else if (edgeBad) toast(`有 ${edgeBad} 条边界用例没通过，展开看看失败原因`, 'error')
      else if (edgeSoft) toast(`${edgeSoft} 条边界用例与参考解不一致（不计入判定，点开看看）`, 'default')
      else if (!judged.length) toast('已运行 · 这些用例没有期望值，只跑不判', 'default')
      // 官方示例全过 + 无硬失败 = 这题做对了（软不一致只提示）
      onRun?.(!hardTotal && judged.length > 0)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sessionReadyRef.current = false
      setVars([])
      pushEntries(makeEntry('error', message))
      toast(message, 'error')
    } finally {
      setRunning(false)
      setBooting(false)
    }
  }

  runRef.current = () => {
    void runAll()
  }

  useImperativeHandle(ref, () => ({
    loadCase(call: string, expected: string) {
      const exists = casesRef.current.some(
        (item) => item.call === call && item.expected === expected,
      )
      if (exists) {
        toast('这个用例已经在下面了')
        setTab('cases')
        return
      }
      addCase(call, expected)
      toast('已载入用例，点「运行」试试', 'success')
    },
    loadCode,
    run() {
      // running 时 runAll 自己会 return：外部连点 / 快捷键重入都是安全的
      void runAll()
    },
    focusEditor() {
      focusEditorNow()
    },
    resetRun() {
      // 「默写一遍」清回模板时要把上一轮结果一起清掉：
      // 否则右侧还挂着「判定 3：3 通过」，看起来像刚写对了（初学者画像 R2 实测）。
      setResults({})
      setOutcome(null)
      setTrace(null)
      setVars([])
    },
  }))

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      const target = event.target as HTMLElement | null
      // 字号快捷键放在 .term 判断之前：终端/用例/控制台/AI 里也允许调字号
      if (mod && !event.altKey) {
        const zone = detectFontZone(target, tabRef.current) ?? 'editor'
        if (event.key === '=' || event.key === '+') {
          event.preventDefault()
          fontRef.current.bump(1, zone)
          return
        }
        if (event.key === '-' || event.key === '_') {
          event.preventDefault()
          fontRef.current.bump(-1, zone)
          return
        }
        if (event.key === '0') {
          event.preventDefault()
          fontRef.current.reset(zone)
          return
        }
      }
      // 终端自己管 Enter / Ctrl+Enter，全局快捷键不能抢（否则一条命令会执行两次）
      if (target?.closest('.term')) return
      if (mod && event.key === 'Enter') {
        event.preventDefault()
        runRef.current()
        return
      }
      if (mod && event.key === '`') {
        event.preventDefault()
        setTab('terminal')
        window.setTimeout(() => terminalRef.current?.focus(), 30)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const submitCommand = async (raw: string) => {
    const command = raw.replace(/\\\s*\n?$/, '')
    if (!command.trim() || termBusy) return
    pushEntries(makeEntry('input', command))
    setTermBusy(true)
    try {
      // preload 永远带上：Worker 被超时杀掉重建、或上次代码有语法错误时，
      // 引擎那边命名空间是空的，会用它重新载入；命名空间正常时引擎会忽略它。
      const outcome = await exec(command, sessionId, {
        preload: codeRef.current,
        prelude,
      })
      sessionReadyRef.current = true
      if (outcome.preloadError) {
        pushEntries(makeEntry('error', `当前代码载入失败：${outcome.preloadError}`))
      }
      if (outcome.stdout.trim()) pushEntries(makeEntry('stdout', outcome.stdout.trimEnd()))
      if (outcome.stderr.trim()) pushEntries(makeEntry('stderr', outcome.stderr.trimEnd()))
      if (outcome.repr) pushEntries(makeEntry('result', outcome.repr, outcome.ms))
      if (outcome.error) pushEntries(makeEntry('error', outcome.error))
      if (!outcome.stdout.trim() && !outcome.stderr.trim() && !outcome.repr && !outcome.error) {
        pushEntries(makeEntry('meta', '（没有输出）', outcome.ms))
      }
      setVars(outcome.vars ?? [])
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sessionReadyRef.current = false
      setVars([])
      pushEntries(makeEntry('error', message))
    } finally {
      setTermBusy(false)
    }
  }

  const inspectVars = async () => {
    if (termBusy) return
    setTermBusy(true)
    try {
      let next = await inspect(sessionId)
      if (!next.length) {
        // 会话还没建：先把编辑器里的代码载进去，再查
        const outcome = await exec('', sessionId, { preload: codeRef.current, reload: true, prelude })
        sessionReadyRef.current = true
        if (outcome.preloadError) {
          pushEntries(makeEntry('error', `当前代码载入失败：${outcome.preloadError}`))
        }
        next = outcome.vars ?? []
        pushEntries(makeEntry('info', '已把编辑器里的代码载入会话'))
      }
      setVars(next)
      pushEntries(
        makeEntry(
          'info',
          next.length
            ? `会话里有 ${next.length} 个变量：${next.map((item) => item.name).join(', ')}`
            : '会话里还没有变量，先敲一行代码试试',
        ),
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      pushEntries(makeEntry('error', message))
    } finally {
      setTermBusy(false)
    }
  }

  const reloadSession = async () => {
    if (termBusy) return
    setTermBusy(true)
    try {
      const outcome = await exec('', sessionId, { preload: codeRef.current, reload: true, prelude })
      sessionReadyRef.current = true
      setVars(outcome.vars ?? [])
      if (outcome.preloadError) {
        pushEntries(makeEntry('error', `当前代码载入失败：${outcome.preloadError}`))
      } else {
        pushEntries(makeEntry('info', '已用编辑器里的最新代码重建会话'))
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      pushEntries(makeEntry('error', message))
    } finally {
      setTermBusy(false)
    }
  }

  const clearSession = async () => {
    if (termBusy) return
    setTermBusy(true)
    try {
      await resetSession(sessionId)
      sessionReadyRef.current = false
      setVars([])
      pushEntries(makeEntry('info', '会话已重置，下次命令会用编辑器里的代码重新载入'))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      pushEntries(makeEntry('error', message))
    } finally {
      setTermBusy(false)
    }
  }

  const startTrace = async (call: string) => {
    if (tracing) return
    if (!call.trim()) {
      toast('这条用例没有调用表达式，没法追踪', 'error')
      return
    }
    setTracing(true)
    setTab('console')
    try {
      const outcome = await runTrace(codeRef.current, wrapCall(call), sessionId, prelude)
      setTrace(outcome)
      if (outcome.error) toast('追踪时抛了异常，看面板里的报错', 'error')
      else if (!outcome.steps.length) toast('这次调用没有进入你自己写的方法', 'error')
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      toast(message, 'error')
    } finally {
      setTracing(false)
    }
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      toast('代码已复制', 'success')
    } catch {
      toast('复制失败，手动选中复制吧', 'error')
    }
  }

  // 终端正在跑命令时按 Ctrl+C：Pyodide 在主线程打断不了，只能终止 Worker 重建会话
  const interruptRun = () => {
    reset()
    sessionReadyRef.current = false
    setVars([])
    setTermBusy(false)
    pushEntries(
      makeEntry('info', '已中断。会话重建了，下一条命令会用编辑器里的最新代码重新载入。'),
    )
  }

  // 终端空状态的示例命令按当前题动态生成，比写死 nums 有用
  const exampleCommands = useMemo(() => {
    const items: { code: string; hint: string }[] = []
    const demo = buildCases()[0]?.call || defaultCall()
    items.push({ code: demo, hint: '跑一条题面示例' })
    const firstParam = signature.params[0]?.name
    if (firstParam) {
      items.push({ code: `print(${firstParam})`, hint: `打印会话里的 ${firstParam}` })
    } else {
      items.push({ code: 'print(Solution)', hint: '看看 Solution 类还在不在' })
    }
    if (kinds.list) items.push({ code: '_build_list([1, 2, 3])', hint: '把数组变成链表' })
    else if (kinds.tree) items.push({ code: '_build_tree([1, None, 2, 3])', hint: '把数组变成二叉树' })
    else items.push({ code: 'Solution', hint: '看看会话里有什么' })
    return items
  }, [problem, defaultCall, signature.params, kinds.list, kinds.tree])

  /**
   * 运行时正在下载 / 正在启动：首次约 10MB，5–13 秒。
   * booting 是「点了运行但 status 还没翻成 loading」的那一帧，也要算进来。
   */
  const loadingRuntime = booting || status === 'loading'

  const statusText =
    status === 'error'
      ? '运行时错误'
      : loadingRuntime
        ? '正在加载运行时（首次约 10MB）'
        : status === 'running'
          ? '运行中…'
          : status === 'ready'
            ? 'Python 就绪'
            : 'Python 待命'

  const resultsList = cases
    .map((item) => ({ item, result: results[item.id] }))
    .filter((entry): entry is { item: TestCase; result: CaseResult } => Boolean(entry.result))

  const totalStdout = resultsList.map((entry) => entry.result.stdout).filter(Boolean).join('')
  const totalStderr = resultsList.map((entry) => entry.result.stderr).filter(Boolean).join('')
  const firstError = resultsList.find((entry) => entry.result.error)?.result.error

  /**
   * 失败原因文案：有期望的用例抛了异常时，说「运行报错」比说「输出不符」更接近事实
   * （判题规则仍然是「有期望按输出比」，这里只改展示）。
   * `'Solution' object has no attribute 'solve'` 这类报错单独翻译成「方法名可能已变」，
   * 比把 Python 原文甩给用户有用（专家画像 F10）。
   */
  const reasonLabel = (result: CaseResult): string => {
    if (result.error) {
      const missing = missingAttribute(result.error)
      if (missing && signature.method && missing !== signature.method) {
        return `方法名可能已变：用例调用 ${missing}，当前签名 ${signature.method}`
      }
    }
    if (result.reason === 'expected' && result.error) return '运行报错 · 输出与期望不符'
    return failReasonText(result.reason, judgeReturnType)
  }

  /**
   * 用例分三段渲染：官方示例平铺 / 自造用例单独一段 / 边界用例收进折叠条。
   * 10 条用例里 7 条是边界，全铺开会把 3 条官方示例直接淹掉；
   * 自造用例必须和官方示例分开统计（专家画像 F12）。
   */
  const caseRows = cases.map((item, index) => ({ item, index }))
  const exampleRows = caseRows.filter(
    (row) => row.item.kind !== 'edge' && row.item.kind !== 'mine',
  )
  const mineRows = caseRows.filter((row) => row.item.kind === 'mine')
  const edgeRows = caseRows.filter((row) => row.item.kind === 'edge')
  const judgedOf = (rows: { item: TestCase }[]) =>
    rows.filter((row) => {
      const result = results[row.item.id]
      return result !== undefined && result.ok !== null
    }).length
  const passedOf = (rows: { item: TestCase }[]) =>
    rows.filter((row) => results[row.item.id]?.ok === true).length
  const failedOf = (rows: { item: TestCase }[]) =>
    rows.filter((row) => results[row.item.id]?.ok === false).length

  /** 列表里的边界用例条数（官方示例之外的那些） */
  const edgeTotal = edgeRows.length
  const edgeJudged = judgedOf(edgeRows)
  /** 跑过之后失败的边界用例条数：用例 tab 的徽标变红 / 折叠条变红都用它 */
  const edgeFailed = edgeRows.filter((row) => results[row.item.id]?.ok === false && !results[row.item.id]?.soft).length
  const edgeSoft = edgeRows.filter((row) => results[row.item.id]?.ok === false && results[row.item.id]?.soft).length
  const exampleJudged = judgedOf(exampleRows)
  const exampleFailed = failedOf(exampleRows)
  const mineJudged = judgedOf(mineRows)
  const mineFailed = failedOf(mineRows)
  // 硬失败才算失败；边界用例的软失败单独计数
  const failedTotal = resultsList.filter((entry) => entry.result.ok === false && !entry.result.soft).length
  const softTotal = resultsList.filter((entry) => entry.result.ok === false && entry.result.soft).length
  const unjudgedTotal = resultsList.filter((entry) => entry.result.ok === null).length

  /**
   * 汇总文案：判定 / 通过 / 未通过 / 只运行 四个数分开说。
   * 全量题库里 94% 的边界用例没有期望值，若写成「7/7 通过」就是假绿灯 ——
   * 一条都没判过时永远不出现「通过」二字。
   * 失败数必须写出来：以前写「判定 4（3 通过）」，剩下那 1 条失败被吞掉，
   * 用户只能自己数（熟练画像 F11、专家画像 F11）。
   */
  const verdictOf = (rows: { item: TestCase }[]) => {
    const total = rows.length
    const ran = rows.filter((row) => results[row.item.id] !== undefined).length
    const judged = judgedOf(rows)
    const passed = passedOf(rows)
    const soft = rows.filter((row) => {
      const result = results[row.item.id]
      return result?.ok === false && result.soft === true
    }).length
    // 判定过的里面：通过的 + 软不一致的，剩下的就是硬失败
    const failed = Math.max(0, judged - passed - soft)
    if (!judged) return `${total} 条 · 判定 0 · 运行 ${ran}`
    const unjudged = total - judged
    return [
      `判定 ${judged}：${passed} 通过`,
      failed ? `${failed} 未通过` : '',
      soft ? `${soft} 与参考解不一致` : '',
      unjudged ? `只运行 ${unjudged}` : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  const exampleVerdict = verdictOf(exampleRows)
  const mineVerdict = verdictOf(mineRows)
  const edgeVerdict = verdictOf(edgeRows)
  const summaryTone = failedTotal
    ? 'fail'
    : softTotal
      ? 'soft'
      : exampleJudged || mineJudged || edgeJudged
        ? 'pass'
        : 'na'
  /** 边界折叠条自己的语义色：硬失败红、与参考解不一致琥珀、全过绿 */
  const edgeTone = edgeFailed ? 'fail' : edgeSoft ? 'soft' : edgeJudged ? 'pass' : 'na'
  /** 边界折叠条上的一句话结论 */
  const edgeHeadline = edgeFailed
    ? `${edgeFailed} 条未通过${edgeSoft ? ` · ${edgeSoft} 条与参考解不一致` : ''}`
    : edgeSoft
      ? `${edgeSoft} 条与参考解不一致（不计入判定）`
      : edgeJudged
      ? edgeJudged < edgeTotal
        ? `${edgeJudged} 条判定通过 · ${edgeTotal - edgeJudged} 条只运行`
        : '全部通过'
      : // 跑过但一条都没判（原地修改题 / 模板态）≠ 还没跑，别说成「还没跑」
        resultsList.length
        ? '未判定'
        : '还没跑'

  const runSummary = resultsList.length
    ? {
        total: resultsList.length,
        passed: resultsList.filter((entry) => entry.result.ok === true).length,
        failed: failedTotal,
        detail: `含 ${resultsList.filter((entry) => entry.item.kind === 'edge').length} 条边界用例\n${resultsList
          .map(({ item, result }, index) => {
            const actual = result.error
              ? `报错：${result.error.split('\n').slice(-1)[0].slice(0, 120)}`
              : `输出 ${result.repr || '（空）'}`
            const tag =
              item.kind === 'edge' ? '[边界] ' : item.kind === 'mine' ? '[自造] ' : ''
            const label = item.name ? `${item.name}：` : ''
            // 软失败（边界用例与参考解不一致）不能写成「判失败」：
            // AI 判题会把「判失败」当硬错误，于是把所有写了防御 guard 的正确解都判错。
            const why =
              result.ok === false
                ? result.soft
                  ? '；与参考解不一致（软失败，不计入判定，不作为判错依据）'
                  : `；判失败：${reasonLabel(result)}`
                : ''
            return `用例${index + 1}${tag}${label}${item.call} → ${actual}；期望 ${item.expected || '（未填）'}${why}`
          })
          .join('\n')
          .slice(0, 1200)}`,
      }
    : null

  const tall = tab === 'ai' || tab === 'terminal'

  /**
   * 一条用例行。官方示例和边界用例共用同一套行样式（边界靠 .case__tag 区分），
   * 折叠只是把边界那批的渲染时机挪到「展开之后」。
   */
  const renderCaseRow = (item: TestCase, index: number) => {
    const result = results[item.id]
    const tone =
      result?.ok === true ? 'pass' : result?.ok === false ? (result.soft ? 'soft' : 'fail') : 'na'
    const diff =
      result && result.ok === false && !result.error && item.expected.trim()
        ? outputDiff(item.expected, result.repr)
        : null
    const mismatch = mismatchById.get(item.id)
    return (
      <div
        className={`case${tone === 'pass' ? ' case--pass' : ''}${
          tone === 'fail' ? ' case--fail' : ''
        }${tone === 'soft' ? ' case--soft' : ''}`}
        key={item.id}
      >
        {item.kind === 'mine' ? (
          // 自造用例给一行名字：空数组 / 2^31-1 这类只有用户自己认得出（专家画像 F13）。
          // 序号挪到这一行，调用 / 期望两行的 .case__no 留空占位保持对齐。
          <div className="case__name-row">
            <span className="case__no">{String(index + 1).padStart(2, '0')}</span>
            <input
              className="case__name"
              value={item.name ?? ''}
              spellCheck={false}
              aria-label={`第 ${index + 1} 条用例的名字`}
              placeholder="用例名（可选），例如「空数组」"
              onChange={(e) => renameCase(item.id, e.target.value)}
            />
          </div>
        ) : null}
        <div className="case__top">
          <span className="case__no">
            {item.kind === 'mine' ? '' : String(index + 1).padStart(2, '0')}
          </span>
          {/* 来源标签：边界 / 自造带徽标，官方示例留空占位保持输入框对齐 */}
          {item.kind === 'edge' ? (
            <span
              className="case__tag"
              title={
                isDataEdgeCase(item)
                  ? '题面数据补的边界用例，不进存档'
                  : '边界用例（期望可留空，但抛异常 / 类型不符会判失败）'
              }
            >
              边界
            </span>
          ) : item.kind === 'mine' ? (
            <span className="case__tag case__tag--mine" title="你自己加的用例，不计入「官方示例」统计">
              自造
            </span>
          ) : (
            <span className="case__tag case__tag--ghost" aria-hidden="true" />
          )}
          <span className="case__label">{isAcm ? '输入' : '调用'}</span>
          {isAcm ? (
            <textarea
              className="case__field case__field--multi"
              rows={2}
              aria-label={`第 ${index + 1} 条用例的标准输入`}
              value={item.call}
              spellCheck={false}
              onChange={(e) =>
                persistCases(
                  cases.map((c) => (c.id === item.id ? { ...c, call: e.target.value } : c)),
                )
              }
              placeholder="每行一个参数（标准输入 stdin）"
            />
          ) : (
            <input
              className="case__field"
              aria-label={`第 ${index + 1} 条用例的调用表达式`}
              value={item.call}
              spellCheck={false}
              onChange={(e) =>
                persistCases(
                  cases.map((c) => (c.id === item.id ? { ...c, call: e.target.value } : c)),
                )
              }
              placeholder={`Solution().${signature.method}(...)`}
            />
          )}
          {result ? (
            <span className={`case__result case__result--${tone}`}>
              {result.ok === true ? <Check /> : null}
              {result.ok === true
                ? '通过'
                : result.ok === false
                  ? result.soft
                    ? '与参考解不一致'
                    : '未通过'
                  : untouched
                    ? '未判定'
                    : '已运行 · 未设期望'}
            </span>
          ) : null}
          {!isAcm ? (
            <button
              className="case__trace"
              onClick={() => void startTrace(item.call)}
              disabled={tracing}
              title="单步追踪：逐行看局部变量"
            >
              <Bug />
            </button>
          ) : null}
          {isDataEdgeCase(item) ? (
            // 数据生成的边界用例删了也会在下次打开时回来，别给假承诺
            <button
              className="case__del"
              disabled
              title="题面数据生成的边界用例，不可删除"
              aria-label="数据生成的边界用例不可删除"
            >
              <Trash2 />
            </button>
          ) : (
            <button
              className="case__del"
              onClick={() => persistCases(cases.filter((c) => c.id !== item.id))}
              aria-label="删除用例"
            >
              <Trash2 />
            </button>
          )}
        </div>
        <div className="case__top" style={{ marginTop: 'var(--sp-1)' }}>
          <span className="case__no" />
          <span className="case__tag case__tag--ghost" aria-hidden="true" />
          <span className="case__label">期望</span>
          {isAcm ? (
            <textarea
              className="case__field case__field--multi"
              rows={2}
              aria-label={`第 ${index + 1} 条用例的期望输出`}
              value={item.expected}
              spellCheck={false}
              onChange={(e) =>
                persistCases(
                  cases.map((c) =>
                    c.id === item.id ? { ...c, expected: e.target.value, expectEmpty: false } : c,
                  ),
                )
              }
              placeholder={
                item.expectEmpty
                  ? '期望空输出（已设为严格判空）'
                  : '期望标准输出 stdout（留空则只运行不判）'
              }
            />
          ) : (
            <input
              className="case__field"
              aria-label={`第 ${index + 1} 条用例的期望输出`}
              value={item.expected}
              spellCheck={false}
              onChange={(e) =>
                persistCases(
                  cases.map((c) => (c.id === item.id ? { ...c, expected: e.target.value } : c)),
                )
              }
              placeholder="留空则只看输出，但抛异常 / 类型不符仍判失败"
            />
          )}
        </div>
        {mismatch ? (
          <div className="case__warn" role="status">
            <TriangleExclamationPoint />
            <span>
              方法名可能已变：这条用例调用 <code>{mismatch}</code>，当前签名是{' '}
              <code>{signature.method}</code>，首跑会报 AttributeError。
            </span>
            <button
              className="btn btn--sm"
              onClick={() => fixCaseMethod(item.id, mismatch)}
              title={`把这条用例的调用改成 ${signature.method}（期望值不动）`}
            >
              改成 {signature.method}
            </button>
          </div>
        ) : null}
        {result && result.ok === false && result.reason ? (
          <div className="case__reason" data-reason={result.reason}>
            {reasonLabel(result)}
          </div>
        ) : null}
        {diff ? (
          <div className="case__actual case__diff">
            <div>
              <span className="case__diff-label">期望</span>
              {diff.expectedParts.map((part, i) => (
                <span
                  key={`e-${i}`}
                  className={part.diff ? 'case__diff-part case__diff-part--diff' : 'case__diff-part'}
                >
                  {part.text}
                </span>
              ))}
            </div>
            <div>
              <span className="case__diff-label">实际</span>
              {diff.actualParts.map((part, i) => (
                <span
                  key={`a-${i}`}
                  className={part.diff ? 'case__diff-part case__diff-part--diff' : 'case__diff-part'}
                >
                  {part.text}
                </span>
              ))}
            </div>
          </div>
        ) : null}
        {result && !untouched && result.ok !== true && !diff ? (
          <div className="case__actual">
            {result.error ? (
              <span style={{ color: 'var(--danger-text)' }}>
                {result.error.split('\n').slice(-2).join(' ')}
              </span>
            ) : result.repr.includes('\n') ? (
              <div className="case__actual--pre">
                <span>实际输出：</span>
                <pre>{result.repr}</pre>
              </div>
            ) : (
              <>
                实际：<strong>{result.repr || '（空）'}</strong>
              </>
            )}
          </div>
        ) : null}
      </div>
    )
  }

  /** 控制台里的一条明细：编号和「用例」tab 保持一致（用例 1、2、3…） */
  const renderConsoleRow = (item: TestCase, index: number) => {
    const result = results[item.id]
    if (!result) return null
    return (
      <div key={item.id} style={{ marginBottom: 'var(--sp-2)' }}>
        <span className={result.ok === true ? 'ok' : result.ok === false ? 'err' : 'dim'}>
          [{index + 1}] {result.ok === true ? 'PASS' : result.ok === false ? 'FAIL' : 'INFO'}
        </span>
        {item.kind === 'edge' ? <span className="console__tag">边界</span> : null}
        {item.kind === 'mine' ? <span className="console__tag console__tag--mine">自造</span> : null}
        {item.name ? <span className="console__name">{item.name}</span> : null}
        <span className="dim">
          {' '}
          · {result.ms}ms · {isAcm ? `stdin ${item.call.split('\n').length} 行` : item.call}
        </span>
        {!isAcm ? (
          <button
            className="console__trace"
            onClick={() => void startTrace(item.call)}
            disabled={tracing}
            title="单步追踪这条用例，逐行看局部变量"
          >
            <Bug /> 追踪
          </button>
        ) : null}
        {result.ok === false && result.reason ? (
          <div className="console__why">判失败：{reasonLabel(result)}</div>
        ) : null}
        {result.ok === null ? (
          <div className="dim">已运行 · 未设期望（只运行不判定）</div>
        ) : null}
        {result.repr ? <div>→ {result.repr}</div> : null}
        {result.error ? <div className="err">{result.error}</div> : null}
      </div>
    )
  }

  return (
    <div
      className="lab"
      ref={rootRef}
      style={
        {
          '--lab-cases-h': `${casesPct}%`,
          // 编辑器与各面板字号：支持按鼠标所在区域 Ctrl+滚轮 或栏内按钮单独调节
          '--lab-code-fs': `${fontSize}px`,
          '--lab-cases-fs': `${casesFont}px`,
          '--lab-console-fs': `${consoleFont}px`,
        } as CSSProperties
      }
    >
      <div className="lab__head">
        <span className="lab__title">{isExam ? '考场代码台' : '代码实验室'}</span>
        <span className="lab__lang">{isAcm ? 'Python 3 · ACM' : 'Python 3'}</span>
        <span className="lab__status" data-tone={status === 'error' ? 'error' : 'ok'}>
          {loadingRuntime || running ? <span className="spinner" /> : null}
          {statusText}
        </span>
        <button className="btn" onClick={() => void copyCode()} title="复制当前代码">
          <ClipboardCopy />
        </button>
        <button
          className="btn"
          onClick={() => {
            setCode(starter)
            if (exam) exam.onSaveCode(starter, true)
            else savePracticeCode(problem.no, starter)
            sessionReadyRef.current = false
            toast(blankStarter ? '已清空代码' : '已恢复初始模板')
          }}
          title={blankStarter ? '清空当前代码' : '恢复初始模板'}
        >
          <RotateCcw />
        </button>
        <button
          className="btn btn--run"
          data-outcome={outcome ?? 'none'}
          onClick={() => void runAll()}
          // 运行时还在下载时也禁用：这时点第二下只会多一次「没有反馈」的体验
          disabled={running || loadingRuntime}
          title={loadingRuntime ? '正在下载 Python 运行时（约 10MB），首次约 5–13 秒' : undefined}
        >
          {loadingRuntime || running ? (
            <span className="spinner" />
          ) : outcome === 'pass' ? (
            <Check />
          ) : (
            <Play />
          )}
          {loadingRuntime ? '加载 Python…' : running ? '运行中' : outcome === 'pass' ? '全部通过' : '运行'}
        </button>
      </div>

      {loadingRuntime ? (
        <div className="lab__banner">
          <span className="spinner" />
          首次运行需要加载 Python 运行时（本地约 10MB），稍等几秒 —— 下载完会自动跑这次运行。
        </div>
      ) : null}

      {status === 'error' ? (
        <div className="lab__banner lab__banner--error">
          <AlertCircle style={{ width: 'var(--sp-3)', height: 'var(--sp-3)' }} />
          {error || 'Python 运行时启动失败'}
          <button className="btn" onClick={() => reset()}>
            重试
          </button>
        </div>
      ) : null}

      <div className="lab__editor">
        <CodeMirror
          ref={editorRef}
          value={code}
          height="100%"
          theme="none"
          extensions={editorExtensions}
          basicSetup={editorBasicSetup}
          onChange={handleEditorChange}
        />
      </div>

      <Splitter
        orientation="horizontal"
        onResize={resizeCases}
        label="拖动调整编辑器与用例区的高度（双击复位）"
      />

      <div className={`lab__cases${tall ? ' lab__cases--tall' : ''}`} data-outcome={outcome ?? 'none'}>
        <div className="lab__cases-head">
          <button
            className={`lab__tab${tab === 'cases' ? ' active' : ''}`}
            onClick={() => setTab('cases')}
            title={
              edgeFailed
                ? `${edgeFailed} 条边界用例未通过`
                : edgeTotal
                  ? `含 ${edgeTotal} 条边界用例`
                  : undefined
            }
          >
            用例{' '}
            <span className={`count${edgeFailed ? ' count--alert' : ''}`}>{cases.length}</span>
          </button>
          <button
            className={`lab__tab${tab === 'console' ? ' active' : ''}`}
            onClick={() => setTab('console')}
          >
            控制台
          </button>
          <button
            className={`lab__tab${tab === 'terminal' ? ' active' : ''}`}
            onClick={() => {
              setTab('terminal')
              window.setTimeout(() => terminalRef.current?.focus(), 30)
            }}
            title={`打开 Python 终端（${MOD_KEY} + \`）`}
          >
            <SquareTerminal style={{ width: 'var(--sp-3)', height: 'var(--sp-3)' }} />
            终端
            {vars.length ? <span className="count">{vars.length}</span> : null}
          </button>
          {!exam?.hideAi ? (
            <button
              className={`lab__tab${tab === 'ai' ? ' active' : ''}`}
              onClick={() => setTab('ai')}
              title="AI 判题与提问（DeepSeek）"
            >
              AI 判题
              {ai.verdict ? (
                <span className="count">
                  {ai.verdict === 'pass' ? '通过' : ai.verdict === 'fail' ? '未通过' : '待定'}
                </span>
              ) : ai.busy ? (
                <span className="count">…</span>
              ) : null}
            </button>
          ) : null}
          {resultsList.length ? (
            <span
              className="lab__summary"
              data-tone={summaryTone}
              title={`官方示例 ${exampleVerdict}${mineRows.length ? ` · 自造用例 ${mineVerdict}` : ''}${
                edgeTotal ? ` · 边界用例 ${edgeVerdict}` : ''
              }${
                unjudgedTotal && (exampleJudged || mineJudged || edgeJudged)
                  ? ` · ${unjudgedTotal} 条未判定`
                  : ''
              }`}
            >
              <strong>示例 {exampleVerdict}</strong>
              {mineRows.length ? <span className="dim"> · 自造 {mineVerdict}</span> : null}
              {edgeTotal ? <span className="dim"> · 边界 {edgeVerdict}</span> : null}
            </span>
          ) : null}
          <div className="lab__cases-tools">
            {tab === 'cases' ? (
              <>
                <div className="ai__font-ctrl" role="group" aria-label="用例字号调节">
                  <button
                    type="button"
                    className="ai__font-btn"
                    disabled={casesFont <= PANEL_FONT_MIN}
                    onClick={() => setCasesFont(writePanelFont('cases', casesFont - 1))}
                    aria-label="缩小用例字号"
                    title="缩小用例字号（Ctrl+滚轮）"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    className="ai__font-val"
                    onClick={() => setCasesFont(writePanelFont('cases', PANEL_FONT_DEFAULT))}
                    title={`用例字号 ${casesFont}px，点击恢复默认 ${PANEL_FONT_DEFAULT}px`}
                    aria-label="恢复默认用例字号"
                  >
                    {casesFont}px
                  </button>
                  <button
                    type="button"
                    className="ai__font-btn"
                    disabled={casesFont >= PANEL_FONT_MAX}
                    onClick={() => setCasesFont(writePanelFont('cases', casesFont + 1))}
                    aria-label="放大用例字号"
                    title="放大用例字号（Ctrl+滚轮）"
                  >
                    A+
                  </button>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    resetToBaseCases(buildCases())
                    setResults({})
                    toast('已重新载入题面示例')
                  }}
                  title="用题面示例重置用例（边界用例会重新追加在后面）"
                >
                  <RotateCcw /> 示例
                </button>
                {!exam?.hideEdgeCases && !isAcm ? (
                  <button className="btn" onClick={addEdgeCases} title="按签名推几条边界用例">
                    <Wand2 /> 边界
                  </button>
                ) : null}
                <button className="btn" onClick={() => addCase()}>
                  <Plus /> 用例
                </button>
              </>
            ) : tab === 'console' ? (
              <>
                <div className="ai__font-ctrl" role="group" aria-label="控制台字号调节">
                  <button
                    type="button"
                    className="ai__font-btn"
                    disabled={consoleFont <= PANEL_FONT_MIN}
                    onClick={() => setConsoleFont(writePanelFont('console', consoleFont - 1))}
                    aria-label="缩小控制台字号"
                    title="缩小控制台字号（Ctrl+滚轮）"
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    className="ai__font-val"
                    onClick={() => setConsoleFont(writePanelFont('console', PANEL_FONT_DEFAULT))}
                    title={`控制台字号 ${consoleFont}px，点击恢复默认 ${PANEL_FONT_DEFAULT}px`}
                    aria-label="恢复默认控制台字号"
                  >
                    {consoleFont}px
                  </button>
                  <button
                    type="button"
                    className="ai__font-btn"
                    disabled={consoleFont >= PANEL_FONT_MAX}
                    onClick={() => setConsoleFont(writePanelFont('console', consoleFont + 1))}
                    aria-label="放大控制台字号"
                    title="放大控制台字号（Ctrl+滚轮）"
                  >
                    A+
                  </button>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    setResults({})
                    setTrace(null)
                  }}
                  title="清空控制台"
                >
                  <Trash2 /> 清空
                </button>
              </>
            ) : null}
          </div>
        </div>

        {tab === 'cases' ? (
          <div className="lab__cases-body">
            {resultsList.length ? (
              // 运行后不再跳控制台，所以汇总必须在这里能读全：
              // 头部那个 .lab__summary 空间不够会被省略号截断（title 里有完整文本）。
              <div className="lab__verdict" data-tone={summaryTone} role="status">
                <span
                  className="lab__verdict-part"
                  data-tone={exampleJudged ? (exampleFailed ? 'fail' : 'pass') : 'na'}
                >
                  <span className="dim">官方示例 </span>
                  <strong>{exampleVerdict}</strong>
                </span>
                {mineRows.length ? (
                  <span
                    className="lab__verdict-part"
                    data-tone={mineJudged ? (mineFailed ? 'fail' : 'pass') : 'na'}
                  >
                    <span className="dim">自造用例 </span>
                    <strong>{mineVerdict}</strong>
                  </span>
                ) : null}
                {edgeTotal ? (
                  <span className="lab__verdict-part" data-tone={edgeTone}>
                    <span className="dim">边界用例 </span>
                    <strong>{edgeVerdict}</strong>
                  </span>
                ) : null}
              </div>
            ) : null}
            {untouched ? (
              <div className="lab__untouched" role="status">
                <Info />
                <span>
                  {blankStarter
                    ? isAcm
                      ? '代码为空 —— 考场不提供代码模板，请自行读取 sys.stdin 并 print 输出结果。'
                      : `代码为空 —— 考场不提供代码模板，请自行定义 class Solution 与 ${signature.method} 方法。`
                    : isAcm
                      ? '还没开始写 —— 先在 solve() 里读取 sys.stdin 并 print 输出，再点运行。'
                      : `还没开始写 —— 先实现 ${signature.method}，再点运行。下面是官方示例，可以先在纸上走一遍。`}
                </span>
              </div>
            ) : null}
            {methodMismatches.length ? (
              <div className="lab__warn" role="status">
                <TriangleExclamationPoint />
                <span>
                  方法名可能已变：有 {methodMismatches.length} 条存档用例调用{' '}
                  <code>{mismatchNames}</code>，当前签名是 <code>{signature.method}</code> ——
                  首跑会报 AttributeError，点用例卡片上的按钮可以一键改过来。
                </span>
              </div>
            ) : null}
            {exampleRows.map(({ item, index }) => renderCaseRow(item, index))}
            {mineRows.length ? (
              <div className="lab__mine">
                <div className="lab__mine-head">
                  <span className="lab__mine-title">自造用例 {mineRows.length} 条</span>
                  <span className="lab__mine-verdict" data-tone={mineFailed ? 'fail' : 'na'}>
                    {mineVerdict}
                  </span>
                  <span className="lab__mine-hint">自己加的用例不计入「官方示例」统计</span>
                </div>
                {mineRows.map(({ item, index }) => renderCaseRow(item, index))}
              </div>
            ) : null}
            {edgeRows.length || edgeOutOfScope.length ? (
              <div className="lab__edge">
                {edgeOutOfScope.length ? (
                  <div className="lab__edge-scope" data-on={includeOutOfScope ? 'true' : undefined}>
                    <span className="lab__edge-scope-text">
                      {includeOutOfScope
                        ? `已显示 ${edgeOutOfScope.length} 条超出题面约束的用例（如 ${edgeOutOfScope[0].outOfConstraintWhy}）—— 它们报错只算提示，不判你没写对。`
                        : edgeInScope.length === 0
                          ? `这道题的自动边界用例全部超出题面约束（如 ${edgeOutOfScope[0].outOfConstraintWhy}），默认一条都不跑。`
                          : `已隐藏 ${edgeOutOfScope.length} 条超出题面约束的用例（如 ${edgeOutOfScope[0].outOfConstraintWhy}），默认不跑，免得打断思路。`}
                    </span>
                    <button className="lab__edge-scope-btn" onClick={toggleOutOfScope}>
                      {includeOutOfScope ? '收起它们' : '仍然显示并运行'}
                    </button>
                  </div>
                ) : null}
                {edgeRows.length ? (
                  <button
                    className="lab__edge-toggle"
                    data-tone={edgeTone}
                    onClick={toggleEdgeOpen}
                    aria-expanded={edgeOpen}
                    title={edgeOpen ? '收起边界用例' : `展开 ${edgeTotal} 条边界用例，逐条看失败原因`}
                  >
                    {edgeOpen ? <ChevronDown /> : <ChevronRight />}
                    <span className="lab__edge-title">边界用例 {edgeTotal} 条</span>
                    <span className="lab__edge-verdict">{edgeHeadline}</span>
                    <span className="lab__edge-action">{edgeOpen ? '收起' : '展开'}</span>
                  </button>
                ) : null}
                {edgeOpen ? edgeRows.map(({ item, index }) => renderCaseRow(item, index)) : null}
              </div>
            ) : null}
            {cases.length === 0 ? (
              <div className="lab__console-empty">
                还没有用例。点右上角「用例」添加，
                <br />
                或者用题面示例自动生成。
              </div>
            ) : null}
          </div>
        ) : tab === 'console' ? (
          <div className="lab__console">
            {trace ? (
              <TracePanel trace={trace} onClose={() => setTrace(null)} />
            ) : null}
            {resultsList.length === 0 && !firstError ? (
              <div className="lab__console-empty">
                {/* 包一层 <p>：grid 会把裸文本和 .kbd 拆成多个网格项，行距会被拉开 */}
                <p>
                  运行结果会显示在这里。
                  <br />
                  先写解法，再按 <span className="kbd">{MOD_KEY} Enter</span>；
                  用例右边的虫子按钮可以逐行追踪。
                </p>
              </div>
            ) : untouched ? (
              <div className="lab__console-empty">
                <p>
                  模板还没改，这次没有跑判题。
                  <br />
                  先写实现，再按 <span className="kbd">{MOD_KEY} Enter</span> 运行。
                </p>
              </div>
            ) : (
              <>
                {/* 汇总先分段：官方示例 / 自造用例 / 边界用例，别让 7 条边界把 3 条示例淹掉 */}
                <div className="console__summary" data-tone={summaryTone}>
                  <span
                    className="console__summary-part"
                    data-tone={exampleJudged ? (exampleFailed ? 'fail' : 'pass') : 'na'}
                  >
                    <span className="dim">官方示例 </span>
                    <strong>{exampleVerdict}</strong>
                  </span>
                  {mineRows.length ? (
                    <span
                      className="console__summary-part"
                      data-tone={mineJudged ? (mineFailed ? 'fail' : 'pass') : 'na'}
                    >
                      <span className="dim"> · 自造 </span>
                      <strong>{mineVerdict}</strong>
                    </span>
                  ) : null}
                  {edgeTotal ? (
                    <span className="console__summary-part" data-tone={edgeTone}>
                      <span className="dim"> · 边界 </span>
                      <strong>{edgeVerdict}</strong>
                    </span>
                  ) : null}
                </div>
                {exampleRows.map(({ item, index }) => renderConsoleRow(item, index))}
                {mineRows.map(({ item, index }) => renderConsoleRow(item, index))}
                {edgeTotal ? (
                  <div className="console__edge">
                    <button
                      className="console__edge-toggle"
                      data-tone={edgeTone}
                      onClick={() => setConsoleEdgeOpen((prev) => !prev)}
                      aria-expanded={consoleEdgeOpen}
                      title={consoleEdgeOpen ? '收起边界明细' : '展开边界明细，逐条看输出和失败原因'}
                    >
                      {consoleEdgeOpen ? <ChevronDown /> : <ChevronRight />}
                      <span>
                        边界用例明细 {edgeTotal} 条
                        {edgeFailed ? ` · ${edgeFailed} 条未通过` : ''}
                      </span>
                      <span className="dim">{consoleEdgeOpen ? '收起' : '展开'}</span>
                    </button>
                    {consoleEdgeOpen
                      ? edgeRows.map(({ item, index }) => renderConsoleRow(item, index))
                      : null}
                  </div>
                ) : null}
                {totalStdout ? (
                  <div>
                    <span className="dim">stdout</span>
                    <div>{totalStdout}</div>
                  </div>
                ) : null}
                {totalStderr ? (
                  <div>
                    <span className="dim">stderr</span>
                    <div className="err">{totalStderr}</div>
                  </div>
                ) : null}
                {firstError && resultsList.every((entry) => !entry.result.repr) ? (
                  <div className="err" style={{ marginTop: 'var(--sp-1)' }}>
                    <X
                      style={{
                        width: 'var(--sp-3)',
                        height: 'var(--sp-3)',
                        verticalAlign: 'middle',
                      }}
                    />{' '}
                    检查一下调用表达式是否和你的方法签名一致。
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : tab === 'terminal' ? (
          <Terminal
            ref={terminalRef}
            entries={entries}
            vars={vars}
            busy={termBusy}
            ready={status === 'ready' || status === 'running'}
            exampleCommands={exampleCommands}
            onSubmit={(command) => void submitCommand(command)}
            onInspect={() => void inspectVars()}
            onReset={() => void clearSession()}
            onLoadCode={() => void reloadSession()}
            onClear={() => setEntries([])}
            onInterrupt={interruptRun}
          />
        ) : !exam?.hideAi ? (
          <AiReview problem={problem} code={code} run={runSummary} />
        ) : null}
      </div>

      <div className="lab__hint">
        <span>
          代码自动保存 · <span className="kbd">{MOD_KEY} Enter</span> 运行 ·{' '}
          <span className="kbd">{MOD_KEY} `</span> 终端 · <span className="kbd">{MOD_KEY} 滚轮</span> 调各区字号
        </span>
        <span className="mono lab__hint-right">
          {/* 字号读数兼复位按钮：Ctrl+= / Ctrl+- / Ctrl+0 / Ctrl+滚轮改了这里立刻能看见 */}
          <button
            className="lab__fs"
            onClick={() => resetFont('editor')}
            title={`编辑器字号 ${fontSize}px（${MOD_KEY} + 滚轮 / ${MOD_KEY} + = / - 调字号，点击复位）`}
            aria-label={`编辑器字号 ${fontSize}px，点击复位`}
          >
            {fontSize}px
          </button>
          <span> · Pyodide · 本地执行</span>
        </span>
      </div>
    </div>
  )
})
