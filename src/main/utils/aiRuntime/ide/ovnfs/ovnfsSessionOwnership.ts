/**
 * OVNFS 会话归属协商与占用
 *
 * 职责：按对端特性决定新建检出是否携带会话标识，并在进程内检出中以独占
 * 占用文件写入归属；同名检出并发或跨会话复用时返回明确冲突，不覆盖他人归属。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** 对端支持会话归属的特性名 */
export const OVNFS_SESSION_FEATURE = 'new.session';

/** 检出元数据文件名 */
export const CHECKOUT_META_FILE = '.yuna-checkout.json';

/** 检出占用文件名 */
export const CHECKOUT_OWNER_FILE = '.yuna-checkout.owner.json';

/** 会话归属协商入参 */
export interface NegotiateNewCheckoutInput {
  /** 新建检出基础参数 */
  args: { dir: string; name: string; rev?: string };
  /** 请求写入的会话标识 */
  session?: string;
  /** 对端声明的可选特性；缺省视为不支持 */
  features?: ReadonlySet<string>;
}

/** 会话归属协商结果 */
export interface NegotiatedNewCheckout {
  /** 实际发送给对端的参数 */
  args: Record<string, unknown>;
  /** 是否已写入会话标识 */
  sessionApplied: boolean;
}

/** 检出占用失败码 */
export type CheckoutReservationFailureCode = 'exists' | 'session_conflict';

/** 检出占用结果 */
export type CheckoutReservation =
  | { ok: true }
  | { ok: false; code: CheckoutReservationFailureCode; message: string };

/** 检出占用入参 */
export interface ReserveCheckoutTargetInput {
  /** 检出目标目录 */
  target: string;
  /** 检出名，用于错误信息 */
  name: string;
  /** 请求写入的会话标识 */
  session?: string;
}

/**
 * 归一化会话标识
 *
 * @param value 原始会话标识
 * @returns 去空白后的标识；空白时 undefined
 */
export function normalizeSessionOwner(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * 按对端特性协商新建检出参数
 *
 * 对端未声明 `new.session` 时丢弃会话字段，保持旧参数语义。
 *
 * @param input 协商入参
 * @returns 实际发送参数与是否写入会话
 */
export function negotiateNewCheckoutSession(input: NegotiateNewCheckoutInput): NegotiatedNewCheckout {
  // 归一后的会话标识
  const session = normalizeSessionOwner(input.session);
  // 对端是否支持会话归属
  const supported = input.features?.has(OVNFS_SESSION_FEATURE) === true;
  if (!session || !supported) {
    return { args: { ...input.args }, sessionApplied: false };
  }
  return { args: { ...input.args, session }, sessionApplied: true };
}

/**
 * 独占占用检出目标目录
 *
 * 目录创建即完成占用，同名并发只有一个调用能成功；已存在时按占用文件或
 * 元数据中的会话判定冲突，绝不覆盖他人归属。
 *
 * @param input 占用入参
 * @returns 占用结果
 */
export async function reserveCheckoutTarget(input: ReserveCheckoutTargetInput): Promise<CheckoutReservation> {
  try {
    await fs.mkdir(input.target);
  } catch (error) {
    if (!isErrno(error, 'EEXIST')) throw error;
    return classifyCheckoutConflict(input);
  }
  // 归一后的会话标识
  const session = normalizeSessionOwner(input.session);
  // 占用记录内容
  const body = JSON.stringify({
    ...(session === undefined ? {} : { session }),
    startedAt: new Date().toISOString(),
  });
  try {
    await fs.writeFile(path.join(input.target, CHECKOUT_OWNER_FILE), body, { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    await fs.rm(input.target, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  return { ok: true };
}

/**
 * 释放检出占用文件
 *
 * @param target 检出目录
 */
export async function releaseCheckoutTarget(target: string): Promise<void> {
  await fs.rm(path.join(target, CHECKOUT_OWNER_FILE), { force: true }).catch(() => undefined);
}

/**
 * 判定同名检出冲突类型
 *
 * @param input 占用入参
 * @returns 冲突结果
 */
async function classifyCheckoutConflict(input: ReserveCheckoutTargetInput): Promise<CheckoutReservation> {
  // 已存在检出的归属会话
  const owner = await readOwnedSession(input.target);
  // 请求方归一后的会话标识
  const requested = normalizeSessionOwner(input.session);
  if (owner !== undefined && (requested === undefined || requested !== owner)) {
    return {
      ok: false,
      code: 'session_conflict',
      message: `检出 ${input.name} 已归属会话 ${owner}，拒绝覆盖`,
    };
  }
  return { ok: false, code: 'exists', message: `检出已存在：${input.name}` };
}

/**
 * 读取已存在检出的归属会话
 *
 * 优先读取占用文件，尚未完成创建时回退元数据。
 *
 * @param target 检出目录
 * @returns 归属会话；无法确定时 undefined
 */
async function readOwnedSession(target: string): Promise<string | undefined> {
  // 占用文件中的会话标识
  const reserved = await readSession(path.join(target, CHECKOUT_OWNER_FILE));
  if (reserved !== undefined) return reserved;
  return readSession(path.join(target, CHECKOUT_META_FILE));
}

/**
 * 从 JSON 文件读取会话标识
 *
 * @param file 文件路径
 * @returns 会话标识；文件缺失或字段非法时 undefined
 */
async function readSession(file: string): Promise<string | undefined> {
  const raw = await fs.readFile(file, 'utf8').catch(() => undefined);
  if (raw === undefined) return undefined;
  // 未收敛的解析结果
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) return undefined;
  // 会话字段原始值
  const candidate = (value as Record<string, unknown>).session;
  return typeof candidate === 'string' ? normalizeSessionOwner(candidate) : undefined;
}

/**
 * 判断异常是否带指定错误码
 *
 * @param error 未知异常
 * @param code 错误码
 * @returns 匹配时为 true
 */
function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === code;
}
