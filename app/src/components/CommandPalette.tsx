import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  BookOpen,
  CalendarDays,
  ChartColumn,
  ClipboardCheck,
  CornerDownLeft,
  ListChecks,
  PanelLeftClose,
  Play,
  RotateCcw,
  Search,
  Settings,
  Sun,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useData } from '../lib/data'
import { useFocusTrap } from '../lib/focus'
import { useProgress } from '../lib/progress'
import { toggleThemeMode, useThemeState } from '../lib/theme'
import { isDue, LEVEL_LABEL } from '../lib/utils'

/**
 * 命令面板 = 搜索 + 命令。
 *
 * 之前它只能搜题目和教程章节，全键盘用户按 Ctrl+K 输入「统计」「导出」得到的是
 * 「统计词频」这类题或者干脆 0 结果 —— 一个叫「全局搜索」的东西找不到功能本身。
 * 现在结果按这个优先级排：
 *   1. 题号精确匹配（搜 322，第一行必须是 322）
 *   2. 命令（今日 / 题库 / 错题本 / 统计 / 教程 / 开始复习 / 设置 / 切主题 / 侧栏）
 *   3. 题目（标题 / 题号 / 标签）
 *   4. 教程章节
 * 命令排第二而不是第一，是因为「精确题号」是更高频、更不容出错的意图。
 */

type CommandId =
  | 'today'
  | 'problems'
  | 'review'
  | 'exam'
  | 'stats'
  | 'tutorials'
  | 'start-review'
  | 'settings'
  | 'theme'
  | 'sidebar'

type ItemKind = 'command' | 'problem' | 'section'

const KIND_LABEL: Record<ItemKind, string> = {
  command: '命令',
  problem: '题目',
  section: '教程章节',
}

interface CommandSpec {
  id: CommandId
  title: string
  sub: string
  /** 额外关键词：让「导出」「复习」「浅色」这类说法也能命中 */
  keywords: string[]
  Icon: LucideIcon
  run: () => void
}

interface Item {
  key: string
  kind: ItemKind
  title: string
  sub: string
  no?: string
  docId?: string
  sectionIndex?: number
  Icon?: LucideIcon
  run?: () => void
}

/**
 * 收起侧栏的状态在 App.tsx（那个文件不归这里改），它只对外暴露了 Ctrl+B。
 * 所以这里模拟一次 Ctrl+B —— 但必须等命令面板真的从 DOM 里消失再按，
 * 因为 App 的快捷键处理第一句就是「有弹层就 return」，早按会被自己挡掉。
 */
function toggleSidebarViaShortcut(attempt = 0) {
  if (document.querySelector('.palette-backdrop') && attempt < 10) {
    window.setTimeout(() => toggleSidebarViaShortcut(attempt + 1), 30)
    return
  }
  window.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }),
  )
}

function matchCommand(command: CommandSpec, query: string): boolean {
  if (!query) return true
  const haystack = `${command.title} ${command.sub} ${command.keywords.join(' ')}`.toLowerCase()
  return haystack.includes(query)
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { problems, tutorials } = useData()
  const { data } = useProgress()
  const { resolved } = useThemeState()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // 焦点陷阱：输入框作为初始焦点；Esc 走 hook（挂在 document 捕获阶段），
  // 所以下面那个 keydown 监听里不再处理 Esc，避免一次按键触发两次 onClose。
  const dialogRef = useFocusTrap(open, onClose, { initialFocus: inputRef })

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
  }, [open])

  /** 到期错题数：错题本 / 开始复习两条命令的副标题要用 */
  const dueCount = useMemo(
    () => Object.values(data.problems).filter((state) => isDue(state)).length,
    [data.problems],
  )

  const commands = useMemo<CommandSpec[]>(() => {
    const go = (to: string) => () => navigate(to)
    return [
      {
        id: 'today',
        title: '今日',
        sub: '今天做什么 · 计划与待复习',
        keywords: ['今日', '今天', '计划', '首页', 'today', 'home'],
        Icon: CalendarDays,
        run: go('/'),
      },
      {
        id: 'problems',
        title: '题库',
        sub: `${problems.length} 道 · 按专题 / 标签 / 难度筛`,
        keywords: ['题库', '题目', '列表', '检索', 'problems', 'list'],
        Icon: ListChecks,
        run: go('/problems'),
      },
      {
        id: 'review',
        title: '错题本',
        sub: dueCount > 0 ? `${dueCount} 道到期待复习` : '暂无到期错题',
        keywords: ['错题本', '错题', '复习', 'review', 'wrong'],
        Icon: RotateCcw,
        run: go('/review'),
      },
      {
        id: 'exam',
        title: '测试',
        sub: '模拟面试 · 华为机考 · 考试本 · ACM 模式',
        keywords: ['测试', '考试', '考试本', '面试', '机考', 'acm', 'exam', 'test'],
        Icon: ClipboardCheck,
        run: go('/exam'),
      },
      {
        id: 'stats',
        title: '统计',
        sub: '掌握度 · 通过率 · 平均用时 · 弱项',
        keywords: ['统计', '数据', '报表', '进度', 'stats', 'progress'],
        Icon: ChartColumn,
        run: go('/stats'),
      },
      {
        id: 'tutorials',
        title: '教程',
        sub: `${tutorials.length} 份精讲 · 按专题读`,
        keywords: ['教程', '精讲', '阅读', 'tutorial', 'docs', 'book'],
        Icon: BookOpen,
        run: go('/tutorials'),
      },
      {
        id: 'start-review',
        title: '开始复习',
        sub: dueCount > 0 ? `直接进队列 · ${dueCount} 道` : '当前没有到期错题',
        keywords: ['开始复习', '复习', '队列', '间隔', 'review', 'start'],
        Icon: Play,
        run: go('/review?start=1'),
      },
      {
        id: 'settings',
        title: '打开设置（导出与导入）',
        sub: '备份 JSON · 导入进度 · 动效与每日目标',
        keywords: [
          '设置',
          '导出',
          '导入',
          '备份',
          '数据',
          'json',
          'export',
          'import',
          'settings',
        ],
        Icon: Settings,
        run: () => window.dispatchEvent(new CustomEvent('lc:open-settings')),
      },
      {
        id: 'theme',
        title: '切换浅色 / 深色',
        sub: `当前：${resolved === 'dark' ? '深色' : '浅色'}`,
        keywords: ['浅色', '深色', '主题', '外观', '切换', 'theme', 'dark', 'light'],
        Icon: Sun,
        run: () => {
          toggleThemeMode()
        },
      },
      {
        id: 'sidebar',
        title: '收起侧栏',
        sub: '再执行一次即展开 · 等价 Ctrl+B',
        keywords: ['侧栏', '收起', '展开', '导航', 'sidebar', 'collapse'],
        Icon: PanelLeftClose,
        run: () => toggleSidebarViaShortcut(),
      },
    ]
  }, [navigate, problems.length, tutorials.length, dueCount, resolved])

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase()
    const toCommandItem = (command: CommandSpec): Item => ({
      key: `c-${command.id}`,
      kind: 'command',
      title: command.title,
      sub: command.sub,
      Icon: command.Icon,
      run: command.run,
    })
    const toProblemItem = (problem: (typeof problems)[number]): Item => ({
      key: `p-${problem.no}`,
      kind: 'problem',
      title: problem.title,
      sub: `No.${problem.no} · ${LEVEL_LABEL[problem.level]} · ${problem.tier} · ${problem.category}`,
      no: problem.no,
    })

    if (!q) {
      const commandItems = commands.map(toCommandItem)
      const p0 = problems
        .filter((p) => p.tier === 'P0')
        .slice(0, 4)
        .map(toProblemItem)
      const docs = tutorials.slice(0, 3).map<Item>((doc) => ({
        key: `d-${doc.id}`,
        kind: 'section',
        title: doc.title,
        sub: `${doc.sections.length} 节 · ${doc.group}`,
        docId: doc.id,
      }))
      return [...commandItems, ...p0, ...docs]
    }

    // 1. 题号精确匹配：搜 322，第一行必须是 322（以前 322 排在第 34 位）
    const exact = problems.filter((p) => p.no === q).map(toProblemItem)
    const exactNos = new Set(exact.map((item) => item.no))

    // 2. 命令：输入「统计」「导出」「复习」先出功能，不是出题目
    const commandItems = commands.filter((command) => matchCommand(command, q)).map(toCommandItem)

    // 3. 题目：标题 / 题号 / 标签
    const matchedProblems = problems
      .filter((p) => !exactNos.has(p.no))
      .filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.no.includes(q) ||
          p.tags.some((tag) => tag.toLowerCase().includes(q)),
      )
      .slice(0, 9)
      .map(toProblemItem)

    // 4. 教程章节
    const matchedSections: Item[] = []
    for (const doc of tutorials) {
      for (const section of doc.sections) {
        if (section.title.toLowerCase().includes(q) || doc.title.toLowerCase().includes(q)) {
          matchedSections.push({
            key: `s-${doc.id}-${section.index}`,
            kind: 'section',
            title: section.title,
            sub: doc.title,
            docId: doc.id,
            sectionIndex: section.index,
          })
        }
        if (matchedSections.length >= 7) break
      }
      if (matchedSections.length >= 7) break
    }

    return [...exact, ...commandItems, ...matchedProblems, ...matchedSections]
  }, [commands, problems, tutorials, query])

  useEffect(() => {
    setActive(0)
  }, [query])

  /** 执行一项：先关面板（命令里有的要等面板消失才好使，比如 Ctrl+B），再做事 */
  const execute = useCallback(
    (item: Item) => {
      onClose()
      if (item.run) {
        item.run()
        return
      }
      if (item.kind === 'problem' && item.no) {
        navigate(`/problems/${item.no}`)
        return
      }
      if (item.docId) {
        navigate(
          `/tutorials/${item.docId}${
            item.sectionIndex !== undefined ? `#sec-${item.sectionIndex}` : ''
          }`,
        )
      }
    },
    [navigate, onClose],
  )

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setActive((i) => Math.min(items.length - 1, i + 1))
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setActive((i) => Math.max(0, i - 1))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        const item = items[Math.min(active, items.length - 1)]
        if (item) execute(item)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, items, execute, open])

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    node?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  return createPortal(
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div
        className="palette"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="palette-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* 弹层标题：视觉上是输入框，读屏需要一个能念出来的名字 */}
        <h2 id="palette-title" className="sr-only">
          全局搜索与命令
        </h2>
        <div className="palette__input">
          <Search />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜题号 / 题目 / 标签 / 教程，或输入「统计」「导出」「复习」执行命令…"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette__results" ref={listRef}>
          {items.length === 0 ? (
            <div className="palette__empty">
              没有匹配结果。试试题号、题目关键词，或者「统计」「导出」「复习」这类命令。
            </div>
          ) : (
            items.map((item, index) => {
              const Icon = item.Icon
              return (
                <div key={item.key}>
                  {index === 0 || items[index - 1].kind !== item.kind ? (
                    <div className="palette__group">{KIND_LABEL[item.kind]}</div>
                  ) : null}
                  <button
                    className={`palette__item${index === active ? ' active' : ''}`}
                    data-active={index === active}
                    data-kind={item.kind}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => execute(item)}
                  >
                    {item.kind === 'problem' ? (
                      <span className="no">{item.no}</span>
                    ) : Icon ? (
                      <Icon />
                    ) : (
                      <BookOpen />
                    )}
                    <span className="title">{item.title}</span>
                    <span className="palette__sub">{item.sub}</span>
                    {index === active ? <CornerDownLeft className="palette__enter" /> : null}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
