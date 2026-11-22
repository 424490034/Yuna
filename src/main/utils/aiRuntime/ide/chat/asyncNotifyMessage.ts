/**
 * 异步通知批次消息：把同一时刻的多条 notify 命中聚合为「一条」系统事件消息。
 * 与后台结果投递共用 <system-notice> 信封：模型据此只读通知，不重跑已完成进程。
 */

import { NOTIFY_MAX_LINES, type NotifyBatch } from './asyncNotifyCore';

/** 异步通知投递消息的种类标识 */
export const ASYNC_NOTIFY_KIND = 'async-notify';

/** 投递消息身份：系统事件通知（非用户请求） */
export const ASYNC_NOTIFY_ORIGIN = 'system-notice';

/** 通知来源类型：后台任务 / 常驻服务 */
export type AsyncNotifyType = 'job' | 'service';

/** 通知来源描述 */
export interface AsyncNotifySource {
  /** 任务 id 或服务名（proc:// 寻址键） */
  id: string;
  /** 来源类型 */
  type: AsyncNotifyType;
  /** 任务命令行（服务以 id 命名，可缺省） */
  command?: string;
  /** notify 正则原文 */
  pattern: string;
  /** 构建投递时的存活判定 */
  running(): boolean;
}

/** 单条待投递通知（来源 + 一个批次） */
export interface AsyncNotifyEntry extends AsyncNotifySource, NotifyBatch {
  /** 归属线程（投递路由键） */
  threadId: string;
  /** 入队时刻的对话代次（代次变更即判失效） */
  epoch?: number;
  /** 是否豁免对话代次守卫（常驻服务通知为真） */
  epochExempt?: boolean;
}

/** 单条来源的合并报告 */
export interface AsyncNotifyReport {
  /** 来源 id */
  id: string;
  /** 来源类型 */
  type: AsyncNotifyType;
  /** 正则原文 */
  pattern: string;
  /** 命中行 */
  lines: string[];
  /** 被省略的行数 */
  omitted: number;
  /** 来源是否仍存活 */
  running: boolean;
  /** 是否因额度耗尽停止 */
  stopped: boolean;
}

/** 构建完成的投递消息（队列投递与渲染共用） */
export interface BuiltAsyncNotifyMessage {
  /** 种类标识（队列分派与渲染路由共用） */
  kind: typeof ASYNC_NOTIFY_KIND;
  /** 注入模型的最新 user 消息正文（= 系统事件信封 + 报告正文） */
  text: string;
  /** 系统事件信封（模型侧框架文本；不含报告正文） */
  notice: string;
  /** 本批次来源报告（落库 meta / 卡片数据源） */
  reports: AsyncNotifyReport[];
  /** 投递消息身份（系统事件通知） */
  origin: typeof ASYNC_NOTIFY_ORIGIN;
  /** 批次所属对话代次（派发前二次校验；代次变更即丢弃） */
  epoch?: number;
  /** 是否豁免对话代次守卫（常驻服务通知为真） */
  epochExempt?: boolean;
}

/** 系统事件信封（声明通知语义，禁止模型重跑来源进程） */
function buildNotifyNotice(): string {
  return [
    '<system-notice>',
    'Background output matched a notify pattern. This is a system event, not a new user request.',
    'The reported lines are the process output only: do NOT re-run the process and do NOT redo finished work.',
    'Act only if the reported lines need a follow-up; otherwise reply with one short acknowledgement.',
    '</system-notice>',
  ].join('\n');
}

/** 转义可能闭合信封或伪造框架块的标签文本 */
function escapeHarnessTags(text: string): string {
  return text.replace(/<(\/?)(system-notice)>/gi, '&lt;$1$2&gt;');
}

/** 单来源报告分段标题 */
function reportTitle(report: AsyncNotifyReport, command?: string): string {
  const kind = report.type === 'service' ? 'service' : 'job';
  const label = command?.trim() ?? '';
  return `── ${kind} ${report.id}${label ? ` (${label})` : ''} · pattern: ${report.pattern} ──`;
}

/** 单来源报告正文（行 + 省略提示 + 存活/停止标注） */
function reportBody(report: AsyncNotifyReport): string {
  const lines = report.lines.map((line) => escapeHarnessTags(line));
  if (report.omitted > 0) {
    lines.push(`…(${report.omitted} more matching lines omitted)`);
  }
  lines.push(`(${report.running ? 'running' : 'finished'}${report.stopped ? '; notices stopped' : ''})`);
  return lines.join('\n');
}

/**
 * 构建异步通知批次消息。
 * 同一来源的多个批次合并为一段，行数上限取 NOTIFY_MAX_LINES；空批次返回 null。
 * @param entries 待投递通知
 * @returns 批量消息；空输入返回 null
 */
export function buildAsyncNotifyBatchMessage(
  entries: readonly AsyncNotifyEntry[],
): BuiltAsyncNotifyMessage | null {
  if (entries.length === 0) {
    return null;
  }
  // info 来源键含类型：任务 id 与服务名分属不同命名空间
  const merged = new Map<string, { command?: string; report: AsyncNotifyReport }>();
  for (const entry of entries) {
    const key = `${entry.type}:${entry.id}`;
    const known = merged.get(key);
    if (!known) {
      merged.set(key, {
        ...(entry.command !== undefined ? { command: entry.command } : {}),
        report: {
          id: entry.id,
          type: entry.type,
          pattern: entry.pattern,
          lines: [...entry.lines],
          omitted: entry.omitted,
          running: entry.running(),
          stopped: entry.stopped,
        },
      });
      continue;
    }
    known.report.lines.push(...entry.lines);
    known.report.omitted += entry.omitted;
    known.report.stopped ||= entry.stopped;
  }
  const blocks = [...merged.values()];
  for (const { report } of blocks) {
    const overflow = report.lines.length - NOTIFY_MAX_LINES;
    if (overflow <= 0) {
      continue;
    }
    report.lines.length = NOTIFY_MAX_LINES;
    report.omitted += overflow;
  }
  const notice = buildNotifyNotice();
  const body = blocks
    .map((block) => `${reportTitle(block.report, block.command)}\n${reportBody(block.report)}`)
    .join('\n\n');
  return {
    kind: ASYNC_NOTIFY_KIND,
    text: `${notice}\n\n${body}`,
    notice,
    reports: blocks.map((block) => block.report),
    origin: ASYNC_NOTIFY_ORIGIN,
  };
}
