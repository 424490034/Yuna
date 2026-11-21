// 审批状态
export type EvalApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired';

// 审批记录
export interface EvalApprovalRecord {
  // 审批请求标识
  requestId: string;
  // 当前状态
  status: EvalApprovalStatus;
  // 工具名称
  tool: string;
  // 申请原因
  reason: string;
  // 创建时间
  createdAt: number;
  // 过期时间
  expiresAt: number;
  // 决策时间
  decidedAt?: number;
  // 决策说明
  decisionReason?: string;
}

// 创建审批请求
export interface EvalApprovalCreateRequest {
  // 可复用的请求标识
  requestId?: string;
  // 工具名称
  tool: string;
  // 申请原因
  reason?: string;
  // 单独设置的有效期
  ttlMs?: number;
}

// 审批账本选项
export interface EvalApprovalLedgerOptions {
  // 默认有效期
  ttlMs?: number;
  // 当前时间函数
  now?: () => number;
  // 请求标识生成函数
  idFactory?: () => string;
}

// 审批账本控制面
export interface EvalApprovalLedger {
  // 创建或复用待审批记录
  request: (request: EvalApprovalCreateRequest) => EvalApprovalRecord;
  // 批准待审批记录
  approve: (requestId: string, reason?: string) => EvalApprovalRecord | null;
  // 拒绝待审批记录
  deny: (requestId: string, reason?: string) => EvalApprovalRecord | null;
  // 读取记录并刷新过期状态
  get: (requestId: string) => EvalApprovalRecord | null;
  // 一次性消费已决策记录
  consume: (requestId: string) => EvalApprovalRecord | null;
  // 列出全部记录
  list: () => EvalApprovalRecord[];
  // 清理过期记录并返回数量
  purgeExpired: () => number;
  // 释放账本资源
  dispose: () => void;
}

// 默认审批有效期，避免审批长期悬挂
const DEFAULT_APPROVAL_TTL_MS = 60_000;

// 克隆记录，避免外部修改内部状态
function cloneRecord(record: EvalApprovalRecord): EvalApprovalRecord {
  return { ...record };
}

// 创建审批账本
export function createEvalApprovalLedger(
  options: EvalApprovalLedgerOptions = {},
): EvalApprovalLedger {
  // 当前时间函数
  const now = options.now ?? Date.now;
  // 默认有效期
  const defaultTtl = options.ttlMs ?? DEFAULT_APPROVAL_TTL_MS;
  // 内部记录表
  const records = new Map<string, EvalApprovalRecord>();
  // 自增序号
  let sequence = 0;

  // 生成请求标识
  const nextId = (): string => {
    if (options.idFactory) {
      return options.idFactory();
    }
    sequence += 1;
    return `approval-${sequence}`;
  };

  // 按当前时间刷新过期状态
  const refresh = (record: EvalApprovalRecord): EvalApprovalRecord => {
    if (record.status !== 'expired' && now() >= record.expiresAt) {
      record.status = 'expired';
    }
    return record;
  };

  // 创建或复用待审批记录
  const request = (input: EvalApprovalCreateRequest): EvalApprovalRecord => {
    const requestId = input.requestId ?? nextId();
    const existing = records.get(requestId);
    if (existing) {
      refresh(existing);
      if (existing.status !== 'expired') {
        return cloneRecord(existing);
      }
    }
    const createdAt = now();
    const ttl = input.ttlMs ?? defaultTtl;
    const record: EvalApprovalRecord = {
      requestId,
      status: 'pending',
      tool: input.tool,
      reason: input.reason ?? '',
      createdAt,
      expiresAt: createdAt + Math.max(0, ttl),
    };
    records.set(requestId, record);
    return cloneRecord(record);
  };

  // 批准待审批记录
  const approve = (requestId: string, reason?: string): EvalApprovalRecord | null => {
    const record = records.get(requestId);
    if (!record) {
      return null;
    }
    refresh(record);
    if (record.status !== 'pending') {
      return null;
    }
    record.status = 'approved';
    record.decidedAt = now();
    if (reason !== undefined) {
      record.decisionReason = reason;
    }
    return cloneRecord(record);
  };

  // 拒绝待审批记录
  const deny = (requestId: string, reason?: string): EvalApprovalRecord | null => {
    const record = records.get(requestId);
    if (!record) {
      return null;
    }
    refresh(record);
    if (record.status !== 'pending') {
      return null;
    }
    record.status = 'denied';
    record.decidedAt = now();
    if (reason !== undefined) {
      record.decisionReason = reason;
    }
    return cloneRecord(record);
  };

  // 读取记录并刷新过期状态
  const get = (requestId: string): EvalApprovalRecord | null => {
    const record = records.get(requestId);
    if (!record) {
      return null;
    }
    return cloneRecord(refresh(record));
  };

  // 一次性消费已决策记录，待审批记录保持不动
  const consume = (requestId: string): EvalApprovalRecord | null => {
    const record = records.get(requestId);
    if (!record) {
      return null;
    }
    refresh(record);
    if (record.status === 'pending') {
      return cloneRecord(record);
    }
    records.delete(requestId);
    return cloneRecord(record);
  };

  // 列出全部记录并刷新过期状态
  const list = (): EvalApprovalRecord[] => {
    return Array.from(records.values()).map((record) => cloneRecord(refresh(record)));
  };

  // 清理过期记录
  const purgeExpired = (): number => {
    let removed = 0;
    for (const [requestId, record] of records) {
      refresh(record);
      if (record.status === 'expired') {
        records.delete(requestId);
        removed += 1;
      }
    }
    return removed;
  };

  // 释放账本资源
  const dispose = (): void => {
    records.clear();
  };

  return { request, approve, deny, get, consume, list, purgeExpired, dispose };
}
