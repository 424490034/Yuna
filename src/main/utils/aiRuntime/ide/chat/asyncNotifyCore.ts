/**
 * 异步通知内核：后台任务 / 常驻服务输出按 notify 正则聚合为批次。
 * 行源、时钟与定时器均可注入，纯逻辑可单测；批次的投递由上层队列负责。
 */

/** 同一批次内匹配行的合并窗口（毫秒） */
export const NOTIFY_BATCH_MS = 200;

/** 单批最多报告的行数（超出只计数） */
export const NOTIFY_MAX_LINES = 50;

/** 单行最多保留的字符数 */
export const NOTIFY_MAX_LINE_CHARS = 400;

/** 快速连续批次额度（服务每次启动只有这些额度） */
export const NOTIFY_BURST = 30;

/** 额度回填周期（毫秒；一个周期回填一个批次额度） */
export const NOTIFY_REFILL_MS = 20_000;

/** 编译完成的 notify 正则 */
export interface NotifyPattern {
  /** 正则原文（投递文案展示） */
  readonly source: string;
  /** 判定单行是否命中 */
  test(line: string): boolean;
}

/**
 * 编译 notify 正则。
 * 正则语法按 JavaScript RegExp 解析；非法表达式抛出带原因的异常。
 * @param source 正则原文
 * @returns 可复用的匹配器
 */
export function compileNotifyPattern(source: string): NotifyPattern {
  let regex: RegExp;
  try {
    regex = new RegExp(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid notify regex: ${message}`);
  }
  return {
    source,
    test: (line: string): boolean => regex.test(line),
  };
}

/** 通知行源：读取自上次读取以来新到达的行 */
export interface NotifyTextSource {
  /**
   * 取走新到达的完整行。
   * @param flush 为真时把尚未换行的尾行也交回
   * @returns 行列表（读取后清空）
   */
  read(flush: boolean): string[];
}

/** 有界行缓冲：追加任意文本，按换行切分后交出完整行 */
export class NotifyLineSource implements NotifyTextSource {
  /** 尚未换行的尾段 */
  private pending = '';

  /** 已切分的待取行 */
  private lines: string[] = [];

  /**
   * 追加一段文本（统一换行符后切分完整行）。
   * @param chunk 文本片段
   */
  append(chunk: string): void {
    // info 统一 CRLF / CR 为 LF，避免 Windows 输出把同一行切成两行
    this.pending += chunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    let index = this.pending.indexOf('\n');
    while (index >= 0) {
      this.lines.push(this.pending.slice(0, index));
      this.pending = this.pending.slice(index + 1);
      index = this.pending.indexOf('\n');
    }
  }

  /** 取走新到达的行（flush 时连同未终止尾行一并交回） */
  read(flush: boolean): string[] {
    if (flush && this.pending.length > 0) {
      this.lines.push(this.pending);
      this.pending = '';
    }
    const out = this.lines;
    this.lines = [];
    return out;
  }
}

/** 一个批次的可投递载荷 */
export interface NotifyBatch {
  /** 命中行（按到达顺序，单行已截断） */
  lines: string[];
  /** 因超出单批上限而未列入的行数 */
  omitted: number;
  /** 额度耗尽：本批是最后一批 */
  stopped: boolean;
}

/** 可取消的定时器句柄 */
export interface NotifyTimerHandle {
  /** 取消定时器 */
  cancel(): void;
}

/** 定时器注入接口（测试可替换为手动推进） */
export interface NotifyScheduler {
  /**
   * 延迟执行一次。
   * @param run 回调
   * @param ms 延迟毫秒
   * @returns 可取消句柄
   */
  schedule(run: () => void, ms: number): NotifyTimerHandle;
}

/** 默认定时器（真实时钟） */
const DEFAULT_SCHEDULER: NotifyScheduler = {
  schedule(run: () => void, ms: number): NotifyTimerHandle {
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return { cancel: () => clearTimeout(timer) };
  },
};

/** 通知器选项 */
export interface OutputNotifierOptions {
  /** 已花额度是否回填（有截止时间的任务为真；无截止时间的服务为假） */
  refill?: boolean;
  /** 时钟注入（测试用） */
  now?: () => number;
  /** 定时器注入（测试用） */
  scheduler?: NotifyScheduler;
}

/**
 * 匹配递增的输出行源并按批次发送。
 * 所有者在每次追加后调用 poll；无人接收时调用 skip；
 * 进程退出且无其他投递通路时调用 finish；输出已由别处投递或取消时调用 stop。
 */
export class OutputNotifier {
  /** 匹配器 */
  private readonly pattern: NotifyPattern;

  /** 行源 */
  private readonly source: NotifyTextSource;

  /** 批次出口 */
  private readonly emit: (batch: NotifyBatch) => void;

  /** 当前批次命中行 */
  private lines: string[] = [];

  /** 当前批次被省略的行数 */
  private omitted = 0;

  /** 批次合并定时器 */
  private timer: NotifyTimerHandle | undefined;

  /** 剩余批次额度 */
  private allowance = NOTIFY_BURST;

  /** 上次回填时刻 */
  private refilledAt: number;

  /** 是否回填额度 */
  private readonly refill: boolean;

  /** 时钟 */
  private readonly now: () => number;

  /** 定时器 */
  private readonly scheduler: NotifyScheduler;

  /** 是否已停止 */
  private stopped = false;

  /**
   * @param pattern notify 匹配器
   * @param source 行源
   * @param emit 批次出口
   * @param options 可选配置
   */
  constructor(
    pattern: NotifyPattern,
    source: NotifyTextSource,
    emit: (batch: NotifyBatch) => void,
    options: OutputNotifierOptions = {},
  ) {
    this.pattern = pattern;
    this.source = source;
    this.emit = emit;
    this.refill = options.refill ?? true;
    this.now = options.now ?? (() => Date.now());
    this.scheduler = options.scheduler ?? DEFAULT_SCHEDULER;
    this.refilledAt = this.now();
  }

  /** 匹配新到达的完整行；有命中时开启合并窗口 */
  poll(): void {
    if (this.stopped) {
      return;
    }
    this.collect(this.source.read(false));
    if (this.lines.length > 0 && !this.timer) {
      this.timer = this.scheduler.schedule(() => this.flush(), NOTIFY_BATCH_MS);
    }
  }

  /**
   * 跳过新到达的完整行（无人可接收时不报告也不计数）。
   * 仍需读取行源以保持行边界，避免半行与下一行粘接。
   */
  skip(): void {
    if (this.stopped) {
      return;
    }
    this.source.read(false);
  }

  /** 进程退出：立即交出未发送的命中行（含未终止尾行），不受合并窗口约束 */
  finish(): void {
    if (this.stopped) {
      return;
    }
    this.collect(this.source.read(true));
    const batch: NotifyBatch = {
      lines: this.lines,
      omitted: this.omitted,
      stopped: false,
    };
    this.stop();
    if (batch.lines.length > 0) {
      this.emit(batch);
    }
  }

  /** 停止通知：丢弃未发送命中行，后续输出不再处理 */
  stop(): void {
    this.stopped = true;
    this.timer?.cancel();
    this.timer = undefined;
    this.lines = [];
    this.omitted = 0;
  }

  /** 收集命中行（空白行不计；超出单批上限只累计省略数） */
  private collect(lines: readonly string[]): void {
    for (const line of lines) {
      if (line.trim().length === 0 || !this.pattern.test(line)) {
        continue;
      }
      if (this.lines.length < NOTIFY_MAX_LINES) {
        this.lines.push(
          line.length > NOTIFY_MAX_LINE_CHARS
            ? line.slice(0, NOTIFY_MAX_LINE_CHARS)
            : line,
        );
      } else {
        this.omitted += 1;
      }
    }
  }

  /** 到点发送：按回填规则结算额度，额度耗尽即最后一批 */
  private flush(): void {
    this.timer = undefined;
    if (this.refill) {
      const cycles = Math.floor((this.now() - this.refilledAt) / NOTIFY_REFILL_MS);
      if (cycles > 0) {
        this.allowance = Math.min(NOTIFY_BURST, this.allowance + cycles);
        this.refilledAt += cycles * NOTIFY_REFILL_MS;
      }
    }
    this.allowance -= 1;
    const batch: NotifyBatch = {
      lines: this.lines,
      omitted: this.omitted,
      stopped: this.allowance <= 0,
    };
    this.lines = [];
    this.omitted = 0;
    this.stopped = batch.stopped;
    this.emit(batch);
  }
}
