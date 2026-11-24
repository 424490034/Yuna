// info 下载进度节流器：窗口内只保留最新值，窗口结束或最终刷新时必定输出最终态

/** 节流器选项 */
export interface ProgressThrottleOptions<T> {
  /** 最小上报间隔（毫秒） */
  intervalMs: number
  /** 实际输出回调 */
  onEmit: (value: T) => void
  /** 当前时间源（测试可注入） */
  now?: () => number
  /** 定时器实现（测试可注入） */
  setTimer?: (handler: () => void, timeout: number) => ReturnType<typeof setTimeout>
  /** 清除定时器实现（测试可注入） */
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

/** 进度节流器句柄 */
export interface ProgressThrottle<T> {
  /** 提交一次进度（可能被合并到下一个窗口） */
  next: (value: T) => void
  /** 立即输出最终态并清除待发值 */
  flushFinal: (value: T) => void
  /** 丢弃待发值与定时器（取消/失败时调用） */
  dispose: () => void
}

/**
 * 创建进度节流器。
 *
 * 语义：
 * - 首次提交立即输出（服务启动后第一次进度不等待）；
 * - 窗口内多次提交只保留最新值，窗口结束时输出；
 * - `flushFinal` 无视窗口立即输出最终值，保证完成态不被节流吞掉；
 * - `dispose` 之后的提交与最终刷新一律忽略，避免取消后仍上报。
 */
export function createProgressThrottle<T>(options: ProgressThrottleOptions<T>): ProgressThrottle<T> {
  /** 最小上报间隔 */
  const intervalMs = Math.max(0, Math.floor(options.intervalMs))
  /** 时间源 */
  const now = options.now ?? Date.now
  /** 定时器创建 */
  const setTimer =
    options.setTimer ??
    ((handler: () => void, timeout: number) => {
      /** 定时器句柄 */
      const timer = setTimeout(handler, timeout)
      // info 进度定时器不应阻止进程退出
      ;(timer as { unref?: () => void }).unref?.()
      return timer
    })
  /** 定时器清除 */
  const clearTimer = options.clearTimer ?? ((timer: ReturnType<typeof setTimeout>) => clearTimeout(timer))
  /** 是否已输出过首个进度 */
  let hasEmitted = false
  /** 上次实际输出时间 */
  let lastEmitAt = 0
  /** 窗口内待输出的最新值 */
  let pending: T | null = null
  /** 待输出值的定时器 */
  let timer: ReturnType<typeof setTimeout> | null = null
  /** 是否已丢弃 */
  let disposed = false

  /** 立即输出并记录时间 */
  const emit = (value: T): void => {
    hasEmitted = true
    lastEmitAt = now()
    options.onEmit(value)
  }

  /** 窗口到点后输出最新待发值 */
  const flushPending = (): void => {
    timer = null
    if (disposed || pending === null) {
      return
    }
    /** 待输出值 */
    const value = pending
    pending = null
    emit(value)
  }

  return {
    next(value: T): void {
      if (disposed) {
        return
      }
      pending = value
      if (timer) {
        return
      }
      /** 距上次输出的间隔 */
      const elapsed = now() - lastEmitAt
      if (!hasEmitted || elapsed >= intervalMs) {
        pending = null
        emit(value)
        return
      }
      timer = setTimer(flushPending, intervalMs - elapsed)
    },
    flushFinal(value: T): void {
      if (disposed) {
        return
      }
      if (timer) {
        clearTimer(timer)
        timer = null
      }
      pending = null
      emit(value)
    },
    dispose(): void {
      disposed = true
      pending = null
      if (timer) {
        clearTimer(timer)
        timer = null
      }
    },
  }
}
