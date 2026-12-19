import { useSyncExternalStore } from 'react'
import { resetExamBook } from './exam-core'
import type { ExamBook, ExamProblemRecord } from './exam-core'
import type { Level, TestCase } from './types'

const STORAGE_KEY = 'lc.exams.v1'
const EXAM_EVENT = 'lc:exams-updated'

function emptyRecord(): ExamProblemRecord {
  return {
    code: '',
    cases: [],
    status: 'unseen',
    flagged: false,
    attempts: 0,
    timeSpentSec: 0,
    lastRunPassed: null,
  }
}

function normalizeCases(raw: unknown): TestCase[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is TestCase => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `case-${idx + 1}`,
      call: typeof item.call === 'string' ? item.call : '',
      expected: typeof item.expected === 'string' ? item.expected : '',
      kind: item.kind === 'mine' || item.kind === 'edge' ? item.kind : 'example',
      name: typeof item.name === 'string' ? item.name : undefined,
    }))
}

function normalizeRecord(raw: unknown): ExamProblemRecord {
  const base = emptyRecord()
  if (!raw || typeof raw !== 'object') return base
  const v = raw as Record<string, unknown>
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
  return {
    code: typeof v.code === 'string' ? v.code : '',
    cases: normalizeCases(v.cases),
    status: v.status === 'passed' || v.status === 'attempted' ? v.status : 'unseen',
    flagged: v.flagged === true,
    attempts: num(v.attempts),
    timeSpentSec: num(v.timeSpentSec),
    lastRunPassed:
      v.lastRunPassed === true ? true : v.lastRunPassed === false ? false : null,
  }
}

function normalizeBook(raw: unknown): ExamBook | null {
  if (!raw || typeof raw !== 'object') return null
  const v = raw as Record<string, unknown>
  if (typeof v.id !== 'string' || !v.id || !Array.isArray(v.problemNos)) return null
  const problemNos = v.problemNos.filter((x): x is string => typeof x === 'string' && x.length > 0)
  if (!problemNos.length) return null
  const levels = Array.isArray(v.levels)
    ? v.levels.filter((x): x is Level => x === 'Easy' || x === 'Medium' || x === 'Hard')
    : (['Easy', 'Medium', 'Hard'] as Level[])
  const records: Record<string, ExamProblemRecord> = {}
  if (v.records && typeof v.records === 'object') {
    for (const [k, rec] of Object.entries(v.records as Record<string, unknown>)) {
      records[k] = normalizeRecord(rec)
    }
  }
  const num = (x: unknown, fallback: number) =>
    typeof x === 'number' && Number.isFinite(x) ? x : fallback
  const now = Date.now()
  return {
    id: v.id,
    name: typeof v.name === 'string' && v.name ? v.name : '未命名考试本',
    mode:
      v.mode === 'huawei-od' ||
      v.mode === 'interview-45' ||
      v.mode === 'interview-90' ||
      v.mode === 'full-book'
        ? v.mode
        : 'random-sprint',
    ioMode: v.ioMode === 'acm' ? 'acm' : 'core',
    pool:
      v.pool === 'hot100' ||
      v.pool === 'top150' ||
      v.pool === 'huawei' ||
      v.pool === 'wrong' ||
      v.pool === 'all'
        ? v.pool
        : 'curated',
    scope: v.scope === 'full' ? 'full' : 'random',
    order: v.order === 'sequential' ? 'sequential' : 'random',
    levels: levels.length ? levels : ['Easy', 'Medium', 'Hard'],
    timeLimitMin:
      typeof v.timeLimitMin === 'number' && Number.isFinite(v.timeLimitMin)
        ? v.timeLimitMin
        : null,
    createdAt: num(v.createdAt, now),
    updatedAt: num(v.updatedAt, now),
    startedAt: num(v.startedAt, now),
    finishedAt: typeof v.finishedAt === 'number' && Number.isFinite(v.finishedAt) ? v.finishedAt : null,
    elapsedSec: num(v.elapsedSec, 0),
    currentIndex: Math.min(Math.max(0, Math.floor(num(v.currentIndex, 0))), problemNos.length - 1),
    problemNos,
    records,
  }
}
const EMPTY_BOOKS: ExamBook[] = []
let cachedRaw: string | null = null
let cachedBooks: ExamBook[] = EMPTY_BOOKS

function readBooksSnapshot(): ExamBook[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === cachedRaw) return cachedBooks
    cachedRaw = raw
    if (!raw) {
      cachedBooks = EMPTY_BOOKS
      return cachedBooks
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      cachedBooks = EMPTY_BOOKS
      return cachedBooks
    }
    cachedBooks = parsed
      .map(normalizeBook)
      .filter((b): b is ExamBook => b !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt)
    return cachedBooks
  } catch {
    return cachedBooks
  }
}

function writeBooks(next: ExamBook[]) {
  const sorted = next.slice().sort((a, b) => b.updatedAt - a.updatedAt)
  const raw = JSON.stringify(sorted)
  try {
    window.localStorage.setItem(STORAGE_KEY, raw)
  } catch {
    // 静默兜底，防止配额满崩溃
  }
  cachedRaw = raw
  cachedBooks = sorted
  window.dispatchEvent(new CustomEvent(EXAM_EVENT))
}

function mutateBook(id: string, updater: (book: ExamBook) => ExamBook) {
  const list = readBooksSnapshot()
  let changed = false
  const next = list.map((book) => {
    if (book.id !== id) return book
    changed = true
    return updater(book)
  })
  if (changed) writeBooks(next)
}

export const examActions = {
  createBook(book: ExamBook) {
    const list = readBooksSnapshot()
    writeBooks([book, ...list])
  },
  deleteBook(id: string) {
    const list = readBooksSnapshot().filter((b) => b.id !== id)
    writeBooks(list)
  },
  resetBook(id: string) {
    mutateBook(id, (book) => resetExamBook(book, Date.now()))
  },
  setCurrentIndex(id: string, index: number) {
    mutateBook(id, (book) => {
      const clamped = Math.max(0, Math.min(book.problemNos.length - 1, index))
      if (book.currentIndex === clamped) return book
      return { ...book, currentIndex: clamped, updatedAt: Date.now() }
    })
  },
  saveProblemCode(id: string, no: string, code: string, isStarter: boolean) {
    mutateBook(id, (book) => {
      const prev = book.records[no] ?? emptyRecord()
      if (prev.code === code) return book
      const nextStatus =
        prev.status === 'passed'
          ? 'passed'
          : isStarter
            ? prev.status
            : 'attempted'
      return {
        ...book,
        updatedAt: Date.now(),
        records: {
          ...book.records,
          [no]: { ...prev, code, status: nextStatus },
        },
      }
    })
  },
  saveProblemCases(id: string, no: string, cases: TestCase[]) {
    mutateBook(id, (book) => {
      const prev = book.records[no] ?? emptyRecord()
      return {
        ...book,
        updatedAt: Date.now(),
        records: {
          ...book.records,
          [no]: { ...prev, cases },
        },
      }
    })
  },
  recordProblemRun(id: string, no: string, passed: boolean | null) {
    mutateBook(id, (book) => {
      const prev = book.records[no] ?? emptyRecord()
      const status =
        passed === true
          ? 'passed'
          : prev.status === 'passed'
            ? 'passed'
            : 'attempted'
      return {
        ...book,
        updatedAt: Date.now(),
        records: {
          ...book.records,
          [no]: {
            ...prev,
            attempts: prev.attempts + 1,
            lastRunPassed: passed,
            status,
          },
        },
      }
    })
  },
  toggleFlag(id: string, no: string) {
    mutateBook(id, (book) => {
      const prev = book.records[no] ?? emptyRecord()
      return {
        ...book,
        updatedAt: Date.now(),
        records: {
          ...book.records,
          [no]: { ...prev, flagged: !prev.flagged },
        },
      }
    })
  },
  tickTime(id: string, no: string, deltaSec = 1) {
    mutateBook(id, (book) => {
      if (book.finishedAt != null) return book
      const prev = book.records[no] ?? emptyRecord()
      return {
        ...book,
        elapsedSec: book.elapsedSec + deltaSec,
        records: {
          ...book.records,
          [no]: { ...prev, timeSpentSec: prev.timeSpentSec + deltaSec },
        },
      }
    })
  },
  finishBook(id: string) {
    mutateBook(id, (book) => ({
      ...book,
      finishedAt: book.finishedAt ?? Date.now(),
      updatedAt: Date.now(),
    }))
  },
}

function subscribe(listener: () => void) {
  const onCustom = () => listener()
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cachedRaw = null
      listener()
    }
  }
  window.addEventListener(EXAM_EVENT, onCustom)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(EXAM_EVENT, onCustom)
    window.removeEventListener('storage', onStorage)
  }
}

export function useExams() {
  const books = useSyncExternalStore(subscribe, readBooksSnapshot, () => EMPTY_BOOKS)
  return {
    books,
    getBook: (id: string) => books.find((b) => b.id === id),
    ...examActions,
  }
}
