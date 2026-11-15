/** 断言行记录 */
export interface CheckRecord {
  /** 检查名称 */
  name: string;
  /** 是否通过 */
  ok: boolean;
  /** 检查明细 */
  detail: string;
  /** 耗时毫秒 */
  durationMs: number;
}

/**
 * 延时等待
 * @param ms 毫秒
 * @returns 等待 Promise
 */
export const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 断言条件成立
 * @param condition 条件
 * @param message 失败信息
 */
export function assert(
  condition: boolean,
  message: string,
): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * 轮询等待条件成立
 * @param predicate 条件
 * @param timeoutMs 超时
 * @param label 等待描述
 */
export const waitFor = async (
  predicate: () => boolean,
  timeoutMs: number,
  label: string,
): Promise<void> => {
  const startedAt = Date.now();
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error(`等待超时：${label}`);
    }
    await delay(25);
  }
};

/**
 * 为 Promise 添加超时
 * @param promise 目标 Promise
 * @param timeoutMs 超时
 * @param label 超时描述
 * @returns 目标结果
 */
export const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`执行超时：${label}`)),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });

/**
 * 步骤记录器
 * 逐步打印并在最后汇总
 */
export class Reporter {
  /** 已记录断言 */
  readonly records: CheckRecord[] = [];
  /** 开始时间 */
  readonly startedAt = Date.now();

  /**
   * 执行一个检查步骤
   * @param name 步骤名称
   * @param run 步骤逻辑
   * @returns 步骤结果
   */
  async step<T>(name: string, run: () => Promise<T>): Promise<T> {
    const startedAt = Date.now();
    process.stdout.write(`- ${name} ... `);
    try {
      const value = await run();
      const durationMs = Date.now() - startedAt;
      this.records.push({
        name,
        ok: true,
        detail: typeof value === 'string' ? value : '',
        durationMs,
      });
      console.log(`OK (${durationMs}ms)`);
      return value;
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      this.records.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
        durationMs,
      });
      console.log(`FAIL (${durationMs}ms)`);
      throw error;
    }
  }

  /**
   * 记录信息性结论
   * @param name 结论名称
   * @param detail 结论明细
   */
  note(name: string, detail: string): void {
    this.records.push({
      name,
      ok: true,
      detail,
      durationMs: 0,
    });
  }
}
