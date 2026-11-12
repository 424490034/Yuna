/**
 * 回退宿主桥接
 *
 * 目的：工具层（ideChatService）不直接依赖存储层 RPC，通过注册回调执行落盘回退，
 * 避免 chatRpc ↔ ideChatService 静态循环依赖。
 */

/** 回退请求 */
export interface RewindRequest {
  /** 线程 id */
  threadId: string;
  /** 目标消息 entry id（检查点模式可为空，由存储层反查 checkpoint 锚点） */
  targetMessageId: string;
  /** 检查点模式：回退到最近一次 checkpoint，并以其报告替换探索记录 */
  fromCheckpoint?: boolean;
  /** 检查点模式的报告正文（落库为分支摘要） */
  report?: string;
}

/** 回退结果 */
export interface RewindResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 可读报告 */
  report?: string;
  /** 回退前分支 leaf entry id（撤销回退时恢复该 leaf） */
  leafEntryId?: string;
  /** 被截断的 entry 数（提示文案用） */
  droppedCount?: number;
}

/** 轮内回退请求（附带发起窗口 id，供执行器回填结果） */
export interface InTurnRewindRequest extends RewindRequest {
  /** 发起窗口 id（结果落库与事件推送用） */
  yunaWinId: string;
}

/** 已注册执行器 */
let rewindHandler: ((request: RewindRequest) => Promise<RewindResult>) | null = null;

/**
 * 注册回退执行器（存储层在 RPC 入口接入）
 *
 * @param handler 执行器
 */
export function registerRewindHandler(
  handler: (request: RewindRequest) => Promise<RewindResult>,
): void {
  rewindHandler = handler;
}

/**
 * 请求执行回退
 *
 * @param request 回退请求
 * @returns 回退结果
 */
export async function requestRewind(request: RewindRequest): Promise<RewindResult> {
  if (!rewindHandler) {
    return { ok: false, error: 'rewind-unavailable' };
  }
  return rewindHandler(request);
}

// info 轮内待执行回退表（threadId → 请求）：工具受理后登记，轮次收敛后由收尾点消费执行
const pendingInTurnRewinds = new Map<string, InTurnRewindRequest>();

/** 轮内回退执行器（存储层注册；含 JSONL 写链等待与结果回填） */
let inTurnRewindExecutor: ((request: InTurnRewindRequest) => Promise<RewindResult>) | null = null;

/**
 * 注册轮内回退执行器（存储层在 RPC 入口接入；传 null 解绑）
 *
 * @param handler 执行器
 */
export function registerInTurnRewindExecutor(
  handler: ((request: InTurnRewindRequest) => Promise<RewindResult>) | null,
): void {
  inTurnRewindExecutor = handler;
}

/**
 * 受理轮内回退：登记待执行目标（不落库；先中止当前轮，收敛后由收尾点消费执行）
 *
 * 同线程重复受理按 last-wins 覆盖（Map.set 后登记者生效），仅最后一次登记目标被执行。
 *
 * @param threadId 线程 id
 * @param targetMessageId 目标消息 entry id（检查点模式传空串）
 * @param yunaWinId 发起窗口 id
 * @param options 检查点模式选项（fromCheckpoint/report）
 */
export function pendInTurnRewind(
  threadId: string,
  targetMessageId: string,
  yunaWinId: string,
  options?: { fromCheckpoint?: boolean; report?: string },
): void {
  pendingInTurnRewinds.set(threadId, {
    threadId,
    targetMessageId,
    yunaWinId,
    ...(options?.fromCheckpoint ? { fromCheckpoint: true } : {}),
    ...(options?.report !== undefined ? { report: options.report } : {}),
  });
}

/**
 * 查询线程是否存在待执行轮内回退（中止收尾判定终止原因用；不消费）
 *
 * @param threadId 线程 id
 */
export function hasPendingInTurnRewind(threadId: string): boolean {
  return pendingInTurnRewinds.has(threadId);
}

/**
 * 收口执行轮内回退（轮次收敛后调用；消费登记并交执行器落库）
 *
 * @param threadId 线程 id
 * @returns 无登记返回 null；有登记返回执行结果（执行器未注册时为不可用）
 */
export async function settleInTurnRewind(threadId: string): Promise<RewindResult | null> {
  const request = pendingInTurnRewinds.get(threadId);
  if (!request) {
    return null;
  }
  pendingInTurnRewinds.delete(threadId);
  if (!inTurnRewindExecutor) {
    return { ok: false, error: 'rewind-unavailable' };
  }
  return inTurnRewindExecutor(request);
}
