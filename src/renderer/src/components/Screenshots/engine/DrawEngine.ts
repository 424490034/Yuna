import { History, HistoryItem, HistoryItemType } from '../types'

/** 双缓冲绘制引擎 - 离屏Canvas缓存已确认绘制，主Canvas仅增量绘制当前操作 */
export class DrawEngine {
  /** 离屏Canvas - 缓存已确认的历史绘制 */
  private offscreenCanvas: HTMLCanvasElement | null = null
  /** 离屏Canvas上下文 */
  private offscreenCtx: CanvasRenderingContext2D | null = null
  /** 主Canvas上下文 */
  private mainCtx: CanvasRenderingContext2D | null = null
  /** requestAnimationFrame ID */
  private rafId: number | null = null
  /** 是否需要重绘 */
  private dirty: boolean = false
  /** 已缓存的history.index */
  private cachedIndex: number = -1
  /** 当前正在绘制的操作项(鼠标移动中) */
  private currentItem: HistoryItem<unknown, unknown> | null = null
  /** 当前Canvas宽度 */
  private canvasWidth: number = 0
  /** 当前Canvas高度 */
  private canvasHeight: number = 0
  /** 缓存最新的history状态 */
  private _lastHistory: History | null = null

  /** 初始化绘制引擎 */
  init(mainCtx: CanvasRenderingContext2D, width: number, height: number): void {
    this.mainCtx = mainCtx
    this.canvasWidth = width
    this.canvasHeight = height
    this.ensureOffscreenCanvas(width, height)
  }

  /** 确保离屏Canvas存在且尺寸匹配 */
  private ensureOffscreenCanvas(width: number, height: number): void {
    if (
      !this.offscreenCanvas ||
      this.offscreenCanvas.width !== width ||
      this.offscreenCanvas.height !== height
    ) {
      this.offscreenCanvas = document.createElement('canvas')
      this.offscreenCanvas.width = width
      this.offscreenCanvas.height = height
      this.offscreenCtx = this.offscreenCanvas.getContext('2d')
      /** 尺寸变化时强制全量重绘 */
      this.cachedIndex = -1
    }
  }

  /** 请求重绘 - 使用rAF节流，每帧最多绘制一次 */
  requestDraw(currentItem: HistoryItem<unknown, unknown> | null): void {
    this.currentItem = currentItem
    this.dirty = true
    if (!this.rafId) {
      this.rafId = requestAnimationFrame(this.flush)
    }
  }

  /** 立即同步重绘(用于mouseup/确认等需要立即反馈的场景) */
  syncDraw(history: History, currentItem: HistoryItem<unknown, unknown> | null): void {
    this.currentItem = currentItem
    this.dirty = true
    this.flushToScreen(history)
  }

  /** 仅更新history引用，不触发重绘(用于Canvas组件的useLayoutEffect) */
  updateHistory(history: History): void {
    this._lastHistory = history
  }

  /** history.index变化时使缓存失效并立即重绘 */
  onHistoryIndexChanged(history: History): void {
    this._lastHistory = history
    this.cachedIndex = -1
    this.dirty = true
    this.flushToScreen(history)
  }

  /** rAF回调 - 执行实际绘制 */
  private flush = (): void => {
    this.rafId = null
    if (!this.dirty || !this.mainCtx) return
    if (this._lastHistory) {
      this.flushToScreen(this._lastHistory)
    }
    this.dirty = false
  }

  /** 执行绘制到屏幕 */
  private flushToScreen(history: History): void {
    if (!this.mainCtx || !this.offscreenCanvas) return

    this.syncOffscreen(history)

    this.mainCtx.clearRect(0, 0, this.canvasWidth, this.canvasHeight)
    this.mainCtx.drawImage(this.offscreenCanvas, 0, 0)

    if (this.currentItem && this.currentItem.type === HistoryItemType.Source) {
      this.currentItem.draw(this.mainCtx, this.currentItem)
    }
  }

  /** 同步离屏Canvas到已确认的历史位置(仅在cachedIndex过期时重绘) */
  private syncOffscreen(history: History): void {
    if (!this.offscreenCtx || !this.offscreenCanvas) return
    if (this.cachedIndex === history.index) return

    this.offscreenCtx.clearRect(0, 0, this.offscreenCanvas.width, this.offscreenCanvas.height)
    history.stack.slice(0, history.index + 1).forEach((item) => {
      if (item.type === HistoryItemType.Source) {
        item.draw(this.offscreenCtx!, item)
      }
    })
    this.cachedIndex = history.index
  }

  /** 销毁绘制引擎，释放资源 */
  destroy(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.offscreenCanvas = null
    this.offscreenCtx = null
    this.mainCtx = null
    this.currentItem = null
    this._lastHistory = null
    this.cachedIndex = -1
    this.dirty = false
  }
}

/** 全局绘制引擎单例 */
let engineInstance: DrawEngine | null = null

/** 获取绘制引擎实例 */
export function getDrawEngine(): DrawEngine {
  if (!engineInstance) {
    engineInstance = new DrawEngine()
  }
  return engineInstance
}

/** 销毁绘制引擎实例 */
export function destroyDrawEngine(): void {
  if (engineInstance) {
    engineInstance.destroy()
    engineInstance = null
  }
}
