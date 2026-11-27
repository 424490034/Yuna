// info RPC 协议增量兼容纯核心：新增字段的宽容读取与未知事件防御（无 I/O，可直接单测）
// info 仅描述本仓行为：未知形状一律降级为空结果，不抛错、不伪装成失败

/** 安全读取普通对象（数组/null/标量一律返回 null） */
function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** bash 结果增量字段（仅字段为 true 时携带，缺省不写） */
export interface BashResultCompatFields {
  /** 命令结束目录与起始目录不同（下一条命令仍从自身 cwd 开始） */
  movedCwd?: true;
  /** 命令结束时打开了 set -e（下一条命令默认关闭） */
  errexit?: true;
}

/**
 * 读取 bash 结果增量字段（movedCwd/errexit）。
 * 未知/缺失/非布尔值一律忽略，保证旧 worker 与新 worker 结果都能消费。
 */
export function readBashResultFields(value: unknown): BashResultCompatFields {
  const record = asRecord(value);
  if (!record) {
    return {};
  }
  return {
    ...(record.movedCwd === true ? { movedCwd: true as const } : {}),
    ...(record.errexit === true ? { errexit: true as const } : {}),
  };
}

/**
 * 从工具结果事件载荷读取 bash 增量字段：
 * 兼容字段直接挂在载荷上，或挂在 rawOutput/result 子对象上（不同桥接来源形状不一）。
 */
export function readBashResultFieldsFromEvent(payload: unknown): BashResultCompatFields {
  const record = asRecord(payload);
  if (!record) {
    return {};
  }
  const direct = readBashResultFields(record);
  if (direct.movedCwd || direct.errexit) {
    return direct;
  }
  const nested = readBashResultFields(record.rawOutput ?? record.result);
  return nested;
}

/**
 * 统计队列头部已被 agent 消费（promoted）的连续条数。
 * 与队列快照一起窄化写入 liveSteered：这些条目不可再被 remove 撤回。
 * 非数组/异常条目不参与计数，避免脏数据导致崩溃。
 */
export function countLiveSteered(queue: unknown): number {
  if (!Array.isArray(queue)) {
    return 0;
  }
  let count = 0;
  for (const item of queue) {
    const record = asRecord(item);
    if (!record || record.status !== 'promoted') {
      break;
    }
    count += 1;
  }
  return count;
}

/** 后台任务结算状态（cancelled 独立于 failed：用户中止不是失败） */
export type RpcAsyncSettlement = 'completed' | 'failed' | 'cancelled';

/** 读取后台任务结算状态：未知/缺省返回 null，由调用方按忽略处理 */
export function readRpcAsyncSettlement(value: unknown): RpcAsyncSettlement | null {
  const record = asRecord(value);
  if (!record) {
    return null;
  }
  const status = record.status;
  if (status === 'completed' || status === 'failed' || status === 'cancelled') {
    return status;
  }
  return null;
}

/** 中止时工具处置：detach=转后台继续执行；cancelled=按取消收口 */
export interface AbortToolDisposition {
  /** 是否请求转后台（不按错误取消） */
  detachTools: boolean;
  /** 是否按取消收口（无转后台请求） */
  cancelled: boolean;
}

/**
 * 解析中止请求的工具处置：
 * detachTools=true 时运行中的 bash/eval 转后台继续，后续以结果投递；
 * 缺省保持取消语义。未知载荷按取消处理，保证旧调用方行为不变。
 */
export function resolveAbortToolDisposition(payload: unknown): AbortToolDisposition {
  const record = asRecord(payload);
  const detachTools = record?.detachTools === true;
  return { detachTools, cancelled: !detachTools };
}

/** rewind 模式：branch=当前会话内移动分支；new-session=复制到新会话 */
export type RewindMode = 'branch' | 'new-session';

/** 解析 rewind 模式（newSession=true 走新会话；缺省保持分支内回退） */
export function resolveRewindMode(payload: unknown): RewindMode {
  const record = asRecord(payload);
  return record?.newSession === true ? 'new-session' : 'branch';
}
