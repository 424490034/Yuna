/** c-ares 无法联系 DNS 服务器的固定诊断文本 */
const DNS_TRANSPORT_FAILURE_TEXTS = [
  'Could not contact DNS servers',
  'Timeout while contacting DNS servers',
  'No DNS servers were configured',
] as const;

/**
 * 判断是否属于 DNS 传输失败
 * 确定性失败（NXDOMAIN、空结果、SERVFAIL）不触发回退
 * @param errorMessage 错误文本
 * @returns 是否为传输失败
 */
export const isDnsContactFailure = (
  errorMessage: string | null | undefined,
): boolean => {
  if (!errorMessage) {
    return false;
  }
  return DNS_TRANSPORT_FAILURE_TEXTS.some((text) =>
    errorMessage.includes(text),
  );
};

/** DNS 回退依赖 */
export interface DnsFallbackDeps {
  /** 当前是否启用异步 DNS */
  getAsyncDns: () => boolean;
  /** 热切换 async-dns */
  applyAsyncDns: (enabled: boolean) => Promise<void>;
  /** 记录站内通知事件，不直接触发系统通知 */
  recordEvent: (input: {
    sourceKey: string;
    title: string;
    body: string;
    gid: string;
  }) => void;
  /** 日志 */
  log?: {
    info: (message: string, detail?: unknown) => void;
    warn: (message: string, detail?: unknown) => void;
  };
}

/** DNS 回退结果 */
export type DnsFallbackResult = 'applied' | 'skipped' | 'failed';

/**
 * DNS 回退控制器
 * 单个会话内首次遇到 DNS 传输失败时切换到系统解析器
 */
export class DnsFallbackController {
  /** 是否已回退 */
  private fellBack = false;
  /** 已处理的任务 */
  private readonly handledGids = new Set<string>();

  constructor(private readonly deps: DnsFallbackDeps) {}

  /**
   * 处理任务错误
   * @param task 错误任务
   * @returns 处理结果
   */
  async handleTaskError(task: {
    gid: string;
    name: string;
    errorMessage: string;
  }): Promise<DnsFallbackResult> {
    if (!task.gid || this.handledGids.has(task.gid)) {
      return 'skipped';
    }
    if (!this.deps.getAsyncDns()) {
      return 'skipped';
    }
    if (!isDnsContactFailure(task.errorMessage)) {
      return 'skipped';
    }

    // 先标记再执行，失败时也不重复自动回退
    this.handledGids.add(task.gid);
    try {
      if (!this.fellBack) {
        await this.deps.applyAsyncDns(false);
        this.fellBack = true;
      }
      this.deps.recordEvent({
        sourceKey: `dns-fallback:${task.gid}`,
        title: 'DNS 解析已回退',
        body: `任务「${task.name || task.gid}」无法联系 DNS 服务器，已切换到系统解析器`,
        gid: task.gid,
      });
      this.deps.log?.info('dns fallback applied', { gid: task.gid });
      return 'applied';
    } catch (error) {
      this.deps.log?.warn('dns fallback failed', {
        gid: task.gid,
        error: (error as { message?: string }).message,
      });
      return 'failed';
    }
  }

  /**
   * 重置会话状态
   */
  reset() {
    this.fellBack = false;
    this.handledGids.clear();
  }
}
