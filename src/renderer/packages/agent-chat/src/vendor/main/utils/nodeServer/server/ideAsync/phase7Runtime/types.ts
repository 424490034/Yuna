/**
 * 七期运行时 RPC 公共类型 — 域标识、统一响应、动作签名与域内错误。
 */

/** 七期运行时支持的全部域（固定顺序） */
export const PHASE7_RUNTIME_DOMAINS = [
  'eval',
  'webkit',
  'proTools',
  'downloads',
  'launch',
  'ovnfs',
  'predict',
  'tiny',
  'spotlight',
  'disasm',
] as const;

/** 七期运行时域标识 */
export type Phase7RuntimeDomain = (typeof PHASE7_RUNTIME_DOMAINS)[number];

/** 七期运行时失败码 */
export type Phase7RuntimeErrorCode =
  | 'invalid-request'
  | 'unknown-domain'
  | 'unknown-action'
  | 'invalid-payload'
  | 'unsafe-input'
  | 'disabled'
  | 'denied'
  | 'domain-error';

/** 七期运行时成功响应 */
export interface Phase7RuntimeSuccess {
  /** 成功标记 */
  ok: true;
  /** 域动作结果 */
  data: unknown;
}

/** 七期运行时失败响应 */
export interface Phase7RuntimeFailure {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: Phase7RuntimeErrorCode;
  /** 可读失败说明 */
  error: string;
}

/** 七期运行时统一响应 */
export type Phase7RuntimeResponse = Phase7RuntimeSuccess | Phase7RuntimeFailure;

/** 七期运行时请求（宽松入参，调度层负责校验） */
export interface Phase7RuntimeRequest {
  /** 域标识 */
  domain?: unknown;
  /** 动作标识 */
  action?: unknown;
  /** 动作负载 */
  payload?: unknown;
}

/** 域动作上下文 */
export interface Phase7DomainContext {
  /** 已校验为对象的负载 */
  payload: Record<string, unknown>;
}

/** 域动作处理函数 */
export type Phase7DomainAction = (
  context: Phase7DomainContext,
) => unknown | Promise<unknown>;

/** 单个域的处理器定义 */
export interface Phase7DomainDefinition {
  /** 动作到处理函数的映射 */
  actions: Record<string, Phase7DomainAction>;
}

/** 全部域的处理器映射 */
export type Phase7DomainHandlerMap = Record<Phase7RuntimeDomain, Phase7DomainDefinition>;

/** 域内可预期错误（由调度层转换为结构化失败） */
export class Phase7RuntimeDomainError extends Error {
  /** 稳定失败码 */
  readonly code: Phase7RuntimeErrorCode;

  constructor(code: Phase7RuntimeErrorCode, message: string) {
    super(message);
    this.name = 'Phase7RuntimeDomainError';
    this.code = code;
  }
}
