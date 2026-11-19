// info Tern 操作响应解析：严格校验目标、块、状态与确认标志，并映射线路错误
// info 不合成默认目标；缺失、空编号或编号错配一律按协议错误拒绝

import { type TernTarget } from './browserTernCore';
import { TernWireError, messageOf } from './browserTernWireTypes';
import {
  TernOperationError,
  type TernBlock,
  type TernClickPoint,
  type TernStatus,
} from './browserTernOperationTypes';

/** 读取 JSON 对象 */
function requireRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TernOperationError('protocol', `${what} 不是 JSON 对象`);
  }
  return value as Record<string, unknown>;
}

/** 读取必填非空字符串 */
function requireString(record: Record<string, unknown>, key: string, what: string): string {
  /** 原始字段值 */
  const raw = record[key];
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new TernOperationError('protocol', `${what}.${key} 不是非空字符串`);
  }
  return raw;
}

/** 读取可选布尔值 */
function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  /** 原始字段值 */
  const raw = record[key];
  return typeof raw === 'boolean' ? raw : undefined;
}

/** 校验确认标志为 true */
function requireFlag(record: Record<string, unknown>, key: string, what: string): void {
  if (record[key] !== true) {
    throw new TernOperationError('protocol', `${what} 未确认 ${key}`);
  }
}

/** 解析单个目标对象 */
function parseTarget(value: unknown, what: string): TernTarget {
  /** 目标对象字段表 */
  const record = requireRecord(value, what);
  /** 目标编号 */
  const target = requireString(record, 'target', what);
  /** 目标标题 */
  const title = requireString(record, 'title', what);
  /** 目标地址 */
  const url = requireString(record, 'url', what);
  /** 可见标记 */
  const shown = optionalBoolean(record, 'shown');
  /** 驱动标记 */
  const driven = optionalBoolean(record, 'driven');
  /** 停靠标记 */
  const docked = optionalBoolean(record, 'docked');
  return {
    target,
    title,
    url,
    ...(shown !== undefined ? { shown } : {}),
    ...(driven !== undefined ? { driven } : {}),
    ...(docked !== undefined ? { docked } : {}),
  };
}

/** 校验请求目标非空 */
export function requireTargetToken(target: string): string {
  /** 去空白后的目标编号 */
  const token = target.trim();
  if (token === '') {
    throw new TernOperationError('invalid', '目标编号不能为空');
  }
  return token;
}

/** 解析目标响应信封 */
export function parseTargetEnvelope(result: unknown, what: string): TernTarget {
  return parseTarget(requireRecord(result, what).target, `${what}.target`);
}

/** 解析带确认标志的目标响应 */
export function parseActionEnvelope(result: unknown, flag: string, what: string): TernTarget {
  /** 响应字段表 */
  const record = requireRecord(result, what);
  requireFlag(record, flag, what);
  return parseTarget(record.target, `${what}.target`);
}

/** 校验响应目标与请求编号一致 */
export function assertTargetMatch(
  requested: string,
  remote: TernTarget,
  what: string,
): TernTarget {
  if (remote.target.trim() === '') {
    throw new TernOperationError('protocol', `${what} 返回空目标编号`, requested);
  }
  if (/^\d+$/.test(requested) && remote.target !== String(Number(requested))) {
    throw new TernOperationError(
      'protocol',
      `${what} 返回目标 ${remote.target} 与请求目标 ${requested} 不一致`,
      requested,
    );
  }
  return remote;
}

/** 解析目标列表响应 */
export function parseTargetList(result: unknown): TernTarget[] {
  /** 响应字段表 */
  const record = requireRecord(result, '目标列表');
  if (!Array.isArray(record.targets)) {
    throw new TernOperationError('protocol', '目标列表缺少数组字段 targets');
  }
  return record.targets.map((item, index) => parseTarget(item, `目标列表[${index}]`));
}

/** 解析块对象 */
function parseBlock(value: unknown, what: string): TernBlock {
  /** 块字段表 */
  const record = requireRecord(value, what);
  /** 块标识 */
  const id = requireString(record, 'id', what);
  /** 所属目标 */
  const target = requireString(record, 'target', what);
  /** 块标题 */
  const title = requireString(record, 'title', what);
  /** 块地址 */
  const url = requireString(record, 'url', what);
  /** 可见标记 */
  const visible = optionalBoolean(record, 'visible');
  return { id, target, title, url, ...(visible !== undefined ? { visible } : {}) };
}

/** 解析块列表响应 */
export function parseBlockList(result: unknown): TernBlock[] {
  /** 响应字段表 */
  const record = requireRecord(result, '块列表');
  if (!Array.isArray(record.blocks)) {
    throw new TernOperationError('protocol', '块列表缺少数组字段 blocks');
  }
  return record.blocks.map((item, index) => parseBlock(item, `块列表[${index}]`));
}

/** 解析面板状态响应 */
export function parseStatus(result: unknown): TernStatus {
  /** 响应字段表 */
  const record = requireRecord(result, '面板状态');
  if (typeof record.ready !== 'boolean') {
    throw new TernOperationError('protocol', '面板状态缺少布尔字段 ready');
  }
  /** 面板编号 */
  const pane =
    typeof record.pane === 'number' && Number.isSafeInteger(record.pane)
      ? record.pane
      : undefined;
  /** 面板版本 */
  const version =
    typeof record.version === 'string' && record.version.trim() !== ''
      ? record.version
      : undefined;
  /** 目标数量 */
  const targetCount =
    typeof record.targetCount === 'number' && Number.isSafeInteger(record.targetCount)
      ? record.targetCount
      : undefined;
  return {
    ready: record.ready,
    ...(pane !== undefined ? { pane } : {}),
    ...(version !== undefined ? { version } : {}),
    ...(targetCount !== undefined ? { targetCount } : {}),
  };
}

/** 校验点击坐标 */
export function requirePoint(point: TernClickPoint): TernClickPoint {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0) {
    throw new TernOperationError('invalid', '点击坐标必须是非负有限数字');
  }
  return { x: point.x, y: point.y };
}

/** 校验非空输入文本 */
export function requireInput(value: string, what: string): string {
  if (value.trim() === '') {
    throw new TernOperationError('invalid', `${what} 不能为空`);
  }
  return value;
}

/** 把线路错误映射为操作错误 */
export function mapWireError(error: unknown, target?: string): TernOperationError {
  if (error instanceof TernOperationError) return error;
  if (error instanceof TernWireError) {
    /** 连接失败统一视为连接关闭 */
    const kind = error.kind === 'connect' ? 'closed' : error.kind;
    return new TernOperationError(kind, error.message, target);
  }
  return new TernOperationError('protocol', `线路异常：${messageOf(error)}`, target);
}
