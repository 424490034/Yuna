/**
 * lspWorkProgress — 服务器工作进度（$/progress）的记录与描述。
 *
 * 服务器在导入/索引项目期间以 begin / report / end 三阶段上报进度；此处按 token
 * 维护标题、消息与百分比，并渲染为「indexing: …」式的可读描述，供连接层与查询回执展示。
 */

/** 单个进度 token 的当前进度 */
export interface LspWorkProgress {
  /** 进度标题（如 importing Gradle project） */
  title?: string;
  /** 进度细节消息（如 indexing 3/10） */
  message?: string;
  /** 完成百分比（0-100，服务器上报时存在） */
  percentage?: number;
}

/** 一次 $/progress 值（字段均为服务器可选上报） */
export interface LspWorkProgressValue {
  /** 进度标题 */
  title?: unknown;
  /** 进度消息 */
  message?: unknown;
  /** 百分比 */
  percentage?: unknown;
}

/** 用一次 $/progress 值更新进度（只覆盖服务器实际提供的字段） */
export function applyWorkProgress(progress: LspWorkProgress, value: LspWorkProgressValue): void {
  if (typeof value.title === 'string') {
    progress.title = value.title;
  }
  if (typeof value.message === 'string') {
    progress.message = value.message;
  }
  if (typeof value.percentage === 'number') {
    progress.percentage = value.percentage;
  }
}

/** 描述仍在进行的进度，如「importing Gradle project (45%)」；无进度返回 undefined */
export function describeActiveProgress(progresses: Iterable<LspWorkProgress>): string | undefined {
  const parts: string[] = [];
  for (const { title, message, percentage } of progresses) {
    // info 标题与消息合并为一段，缺省时回落到 working，避免出现空描述
    let text = [title, message].filter((part): part is string => Boolean(part)).join(': ') || 'working';
    if (percentage !== undefined) {
      text += ` (${Math.round(percentage)}%)`;
    }
    parts.push(text);
  }
  return parts.length > 0 ? parts.join('; ') : undefined;
}
