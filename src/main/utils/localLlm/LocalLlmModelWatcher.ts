/**
 * 模型目录监听器。
 *
 * 监听模块的 models 目录并合并短时间内的多次文件事件，触发一次强制重扫。
 * 监听失败（目录不存在、平台不支持递归监听）时静默退化，不影响手动重新扫描。
 */
import { watch as fsWatch, type FSWatcher } from 'node:fs';

// 文件系统监听实现的最小类型
export type LocalLlmWatchImpl = (
  filename: string,
  options: { recursive: boolean },
  listener: () => void,
) => FSWatcher;

// 监听器构造参数
export interface LocalLlmModelWatcherOptions {
  // 要监听的模型目录绝对路径
  dir: string;
  // 合并后的回调
  onChange: () => void;
  // 合并窗口（毫秒）
  debounceMs?: number;
  // 测试可注入的 watch 实现
  watchImpl?: LocalLlmWatchImpl;
}

// 模型目录监听器
export class LocalLlmModelWatcher {
  // 构造参数
  private readonly options: LocalLlmModelWatcherOptions;
  // 底层监听句柄
  private watcher: FSWatcher | null = null;
  // 合并定时器
  private timer: ReturnType<typeof setTimeout> | null = null;
  // 是否已启动
  private started = false;

  constructor(options: LocalLlmModelWatcherOptions) {
    this.options = options;
  }

  // 启动监听；失败时返回 false 且不抛出
  start(): boolean {
    if (this.started) {
      return this.watcher !== null;
    }
    this.started = true;
    try {
      const watchImpl = this.options.watchImpl ?? fsWatch;
      const watcher = watchImpl(
        this.options.dir,
        { recursive: true },
        () => this.schedule(),
      );
      watcher.on('error', () => this.stop());
      watcher.unref?.();
      this.watcher = watcher;
      return true;
    } catch {
      this.watcher = null;
      return false;
    }
  }

  // 停止监听并清理待触发的合并定时器
  stop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.watcher !== null) {
      try {
        this.watcher.close();
      } catch {
        // 关闭失败无需影响调用方
      }
      this.watcher = null;
    }
    this.started = false;
  }

  // 合并连续事件，只触发一次重扫
  private schedule(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.watcher !== null) {
        this.options.onChange();
      }
    }, this.options.debounceMs ?? 500);
  }
}
