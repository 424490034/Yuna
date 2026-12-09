import { desktop } from './desktop'
import { OSA_BASE } from './store'

// 明亮 / 夜间：默认跟随系统，也可以在设置里固定一种。选择记在这台设备上（localStorage），不同设备各管各的。
// 页面上实际用哪种写在 <html data-theme="light|dark">，CSS 按它取颜色；index.html 里有一小段在页面画出来之前先设好，免得闪一下。
// 桌面 App 的外壳（标题栏、状态栏）通过 setTheme 跟着换
export type ThemePref = 'system' | 'light' | 'dark'
const KEY = 'osa.theme'
const system = matchMedia('(prefers-color-scheme: dark)')

export function themePref(): ThemePref {
  try { const v = window.localStorage.getItem(KEY); if (v === 'light' || v === 'dark') return v } catch { /* 无痕窗口 */ }
  return 'system'
}

export const isDark = () => document.documentElement.dataset.theme !== 'light'

export const canSetTheme = true

function apply() {
  const pref = canSetTheme ? themePref() : 'system'
  const theme = pref === 'system' ? (system.matches ? 'dark' : 'light') : pref
  const root = document.documentElement
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111113' : '#ffffff')
  if (root.dataset.theme === theme) return
  root.dataset.theme = theme
  window.dispatchEvent(new CustomEvent('osa-theme'))
}

export function setThemePref(pref: ThemePref, fromIde = false) {
  try { if (pref === 'system') window.localStorage.removeItem(KEY); else window.localStorage.setItem(KEY, pref) } catch { /* 无痕窗口 */ }
  desktop?.setTheme?.(pref === 'system' ? null : pref)
  apply()
  if (!fromIde) syncColorModeToIde(pref)   // Electron 里和 IDE 外观是同一套：改这边，IDE 那边跟着变
}

// info 把配色模式写到 IDE 的设置（ui.colorMode）：nodeServer 落盘后广播所有窗口，
// info IDE 窗口和 Super Agent 自己都会收到广播应用同一明暗。独立桌面外壳/网页版没有 IDE，不同步。
// info RPC 的 set 是部分补丁浅合并，只带 ui.colorMode 不会动别的设置。
function syncColorModeToIde(pref: ThemePref) {
  const electron = (window as unknown as { electron?: { osa?: unknown } }).electron
  if (!electron?.osa) return
  void fetch(OSA_BASE() + '/api/ide/settings/rpc', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'set', settings: { ui: { colorMode: pref } } }),
  }).catch(() => { /* 主进程没起来就算了，本地已经生效 */ })
}

// 页面实际的明暗变了（换了设置、或跟随系统时系统变了）就调 fn；返回取消的函数
export function onThemeChange(fn: () => void) {
  window.addEventListener('osa-theme', fn)
  return () => window.removeEventListener('osa-theme', fn)
}

export function initTheme() {
  apply()
  applyBubbles()
  system.addEventListener('change', apply)
  window.addEventListener('storage', e => { if (e.key === KEY) apply(); if (e.key === BUBBLE_KEY) applyBubbles() })   // 别的标签页改了
  if (canSetTheme && desktop?.setTheme) { const p = themePref(); desktop.setTheme(p === 'system' ? null : p) }
}

// 对话的排法：平铺（Bot 的话直接铺在正文里，默认）或气泡（你在右、Bot 在左，各自一张卡片）。也记在这台设备上。
// 写在 <html data-bubbles>，只是 CSS 换个样子
export type BubblePref = 'flat' | 'bubbles'
const BUBBLE_KEY = 'osa.bubbles'

export function bubblePref(): BubblePref {
  try { if (window.localStorage.getItem(BUBBLE_KEY) === 'bubbles') return 'bubbles' } catch { /* 无痕窗口 */ }
  return 'flat'
}

function applyBubbles() {
  const root = document.documentElement
  if (bubblePref() === 'bubbles') root.dataset.bubbles = ''
  else delete root.dataset.bubbles
}

export function setBubblePref(pref: BubblePref) {
  try { if (pref === 'flat') window.localStorage.removeItem(BUBBLE_KEY); else window.localStorage.setItem(BUBBLE_KEY, pref) } catch { /* 无痕窗口 */ }
  applyBubbles()
}
