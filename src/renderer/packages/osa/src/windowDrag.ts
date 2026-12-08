// Electron 无边框窗口的头部拖动（兜底实现）：
// -webkit-app-region: drag 在部分 Electron 42 环境（尤其 dev 的多实例会话）不生效，
// 这里用 pointer 拖动 + IPC 增量移动窗口兜底：命中顶部三段头部的空白区就启动拖动。
// 按钮等交互件标了 no-drag 的语义在这里同样适用：命中交互元素时不启动。
// 纯网页（没有 window.electron.osa.moveWindow）什么都不做。

type ElectronBridge = {
  osa?: {
    moveWindow?: (dx: number, dy: number) => Promise<boolean>
    isMaximized?: () => Promise<boolean>
    toggleMaximizeCurrentWindow?: () => Promise<unknown>
  }
}

const electron = (): ElectronBridge | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { electron?: ElectronBridge }).electron

// 头部区域：点这些元素（或它们的非交互后代）都能拖
const DRAG_SEL = '.side-top, .chat-head, .ph'
// 命中这些（或在其内）不拖：按钮、链接、输入、下拉、菜单、右键目标
const NO_DRAG_SEL =
  'button, a, input, textarea, select, label, [role="button"], [role="tab"], [role="menu"], [role="menuitem"], [data-no-drag]'

let attached = false

export function attachWindowDrag() {
  if (attached || typeof document === 'undefined') return
  if (!electron()?.osa?.moveWindow) return   // 只有 Electron 里的 Super Agent 窗口需要
  attached = true

  let dragging = false
  let moved = false
  let lastX = 0
  let lastY = 0
  let pointerId = -1

  document.addEventListener('pointerdown', (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return
    const target = e.target instanceof Element ? e.target : null
    if (!target) return
    const head = target.closest<HTMLElement>(DRAG_SEL)
    if (!head) return
    if (target.closest(NO_DRAG_SEL)) return
    dragging = true
    moved = false
    pointerId = e.pointerId
    lastX = e.screenX
    lastY = e.screenY
  }, true)

  document.addEventListener('pointermove', (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return
    const dx = e.screenX - lastX
    const dy = e.screenY - lastY
    if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return   // 死区：防误触
    moved = true
    lastX = e.screenX
    lastY = e.screenY
    void electron()?.osa?.moveWindow?.(dx, dy)
  }, true)

  const finish = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pointerId) return
    dragging = false
  }
  document.addEventListener('pointerup', finish, true)
  document.addEventListener('pointercancel', finish, true)

  // 双击头部空白：最大化/还原（对齐系统标题栏习惯）
  document.addEventListener('dblclick', (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null
    if (!target) return
    if (!target.closest(DRAG_SEL) || target.closest(NO_DRAG_SEL)) return
    void electron()?.osa?.toggleMaximizeCurrentWindow?.()
  })
}
