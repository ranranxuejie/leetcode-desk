import { loadUiNumber, saveUiNumber } from './ui'

export type LabPanelZone = 'cases' | 'console' | 'term'

export const PANEL_FONT_MIN = 11
export const PANEL_FONT_MAX = 20
export const PANEL_FONT_DEFAULT = 12

const ZONE_META: Record<LabPanelZone, { key: string; event: string; label: string }> = {
  cases: { key: 'cases.font', event: 'lc:cases-font', label: '用例字号' },
  console: { key: 'console.font', event: 'lc:console-font', label: '控制台字号' },
  term: { key: 'term.font', event: 'lc:term-font', label: '终端字号' },
}

export function clampPanelFont(value: number): number {
  if (!Number.isFinite(value)) return PANEL_FONT_DEFAULT
  return Math.min(PANEL_FONT_MAX, Math.max(PANEL_FONT_MIN, Math.round(value)))
}

export function readPanelFont(zone: LabPanelZone): number {
  return clampPanelFont(loadUiNumber(ZONE_META[zone].key, PANEL_FONT_DEFAULT))
}

export function writePanelFont(zone: LabPanelZone, value: number): number {
  const next = clampPanelFont(value)
  saveUiNumber(ZONE_META[zone].key, next)
  window.dispatchEvent(new CustomEvent<number>(ZONE_META[zone].event, { detail: next }))
  return next
}

export function panelFontEvent(zone: LabPanelZone): string {
  return ZONE_META[zone].event
}

export function panelFontLabel(zone: LabPanelZone): string {
  return ZONE_META[zone].label
}
