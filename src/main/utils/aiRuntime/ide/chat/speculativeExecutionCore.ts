/**
 * speculativeExecutionCore — 流式参数预判执行协调器
 *
 * 职责：工具参数仍在流式传输时先登记候选并启动只读执行；分发接缝（execute）按候选 id +
 * 规范参数指纹认领已算好的结果，校验通过才提交（副作用在提交时刻才落地），
 * 不匹配/失败/中止一律丢弃并回退常规执行。
 * 语义：结果复用（认领命中跳过重复执行）；快照摘要证据链在提交前复核，保证交付内容未漂移。
 */

/** 推测资源访问条目（当前推测面仅放行本地文件读） */
export interface SpeculativeResourceAccess {
  // info 资源绝对路径
  path: string;
  // info 访问类型（仅读）
  access: 'read';
}

/** 工具推测副作用描述 */
export type ToolSpeculationEffect =
  | { kind: 'pure' }
  | { kind: 'local_read'; resources: readonly SpeculativeResourceAccess[] };

/** 工具推测资格评估结果 */
export type ToolSpeculationAssessment =
  | { eligible: false; reason: string }
  | { eligible: true; effect: ToolSpeculationEffect };

/** 本地读快照证据（提交前复核摘要一致才落地副作用） */
export interface SpeculativeReadEvidence {
  kind: 'local_read';
  // info 资源绝对路径（realpath 归一）
  resource: string;
  // info 快照内容 sha256 摘要
  snapshotDigest: string;
  // info 快照时点 stat 指纹（提交时补登 seen 用）
  mtimeMs: number;
  size: number;
}

/** 推测执行产物（result 直接作为工具结果交付） */
export interface SpeculativePhysicalOutcome {
  result: unknown;
  evidence?: SpeculativeReadEvidence;
}

/** 候选执行上下文（策略与宿主共用） */
export interface SpeculativeCandidateContext {
  toolName: string;
  // info 入队时的规范参数对象（与分发参数指纹一致才可认领）
  args: Record<string, unknown>;
  operations: readonly SpeculativeResourceAccess[];
  effect: ToolSpeculationEffect;
}

/** 工具推测策略：评估 + 暂存期执行（不得落副作用） + 可选提交回调 */
export interface SpeculativeToolPolicy {
  assess: (args: Record<string, unknown>) => ToolSpeculationAssessment;
  execute: (
    context: SpeculativeCandidateContext,
    signal: AbortSignal,
  ) => Promise<SpeculativePhysicalOutcome>;
  commit?: (
    context: SpeculativeCandidateContext,
    outcome: SpeculativePhysicalOutcome,
  ) => Promise<SpeculativePhysicalOutcome | undefined> | SpeculativePhysicalOutcome | undefined;
}

/** 推测执行宿主：授权 / 证据捕获 / 复核 / 提交 / 丢弃钩子 */
export interface SpeculativeOperationHost {
  authorize: (context: SpeculativeCandidateContext) => boolean | Promise<boolean>;
  captureEvidence?: (
    context: SpeculativeCandidateContext,
    signal: AbortSignal,
  ) => Promise<SpeculativeReadEvidence | undefined>;
  validate?: (
    context: SpeculativeCandidateContext,
    evidence: SpeculativeReadEvidence | undefined,
  ) => boolean | Promise<boolean>;
  commit?: (
    context: SpeculativeCandidateContext,
    evidence: SpeculativeReadEvidence | undefined,
  ) => boolean | Promise<boolean>;
  discard?: (context: SpeculativeCandidateContext, reason: string) => void;
}

/** 推测执行遥测事件（调试观测；不参与业务判定） */
export interface SpeculativeExecutionTelemetry {
  candidateId: string;
  toolName: string;
  outcome: 'ineligible' | 'committed' | 'discarded' | 'failed';
  reason?: string;
}

/** 协调器配置 */
export interface SpeculativeExecutionConfig {
  maxInFlight?: number;
  host: SpeculativeOperationHost;
  onTelemetry?: (event: SpeculativeExecutionTelemetry) => void;
}

/** 默认并发上限（流式预判的只读操作最多并行数） */
export const DEFAULT_SPECULATIVE_MAX_IN_FLIGHT = 2;

/** 对象键序递归排序（canonicalJson 内部用；数组保持原序） */
function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortValue(record[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * 键序稳定的 JSON 序列化（对象键递归排序）：参数指纹比较的数据源
 * @param value 任意 JSON 值
 * @returns 规范 JSON 字符串
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

/**
 * 生成执行指纹（工具名 + 规范参数 + 副作用形态）：入队与分发两侧一致才允许认领
 * @param toolName 工具名
 * @param args 工具参数
 * @param effect 副作用描述
 * @returns 指纹字符串
 */
export function createExecutionFingerprint(
  toolName: string,
  args: unknown,
  effect: ToolSpeculationEffect,
): string {
  const resources =
    effect.kind === 'local_read'
      ? effect.resources.map((resource) => `${resource.access}:${resource.path}`)
      : [];
  return [toolName, canonicalJson(args), effect.kind, ...resources].join('\u0001');
}

/** 候选内部状态（队列/在途/已决/失败） */
interface SpeculativeCandidate {
  candidateId: string;
  toolName: string;
  context: SpeculativeCandidateContext;
  policy: SpeculativeToolPolicy;
  controller: AbortController;
  state: 'queued' | 'running' | 'completed' | 'failed';
  // info 认领守卫：同一候选只允许一次认领提交，重复认领直接放弃
  claimed: boolean;
  outcome?: SpeculativePhysicalOutcome;
  // info 失败原因（执行失败时透传遥测）
  failureReason?: string;
  settled: Promise<void>;
  resolveSettled: () => void;
}

/** 认领入参（会话层组装） */
export interface SpeculativeAdmissionInput {
  candidateId: string;
  toolName: string;
  args: Record<string, unknown>;
  assessment: ToolSpeculationAssessment;
  policy: SpeculativeToolPolicy;
}

/**
 * 推测执行协调器：入队（授权 + 有界并发启动）、认领（指纹校验 + 证据复核 + 提交）、
 * 丢弃（中止在途 + 清账）；close 一次性丢弃全部未认领候选。
 */
export class SpeculativeOperationCoordinator {
  /** 最大在途执行数（默认 2；非法值回落默认） */
  readonly maxInFlight: number;

  private readonly candidates = new Map<string, SpeculativeCandidate>();

  private readonly queue: SpeculativeCandidate[] = [];

  private readonly host: SpeculativeOperationHost;

  private readonly onTelemetry?: (event: SpeculativeExecutionTelemetry) => void;

  private inFlight = 0;

  private closed = false;

  constructor(config: SpeculativeExecutionConfig) {
    const raw = config.maxInFlight;
    this.maxInFlight =
      typeof raw === 'number' && Number.isFinite(raw) && raw >= 1
        ? Math.floor(raw)
        : DEFAULT_SPECULATIVE_MAX_IN_FLIGHT;
    this.host = config.host;
    this.onTelemetry = config.onTelemetry;
  }

  /** 当前登记候选数（测试观测用） */
  get candidateCount(): number {
    return this.candidates.size;
  }

  /**
   * 登记候选并按并发上限启动（授权拒绝/不适格返回 false；同 id 重复登记拒绝）
   * @param input 候选入参（id/工具名/参数/评估/策略）
   * @returns 是否登记成功
   */
  async admit(input: SpeculativeAdmissionInput): Promise<boolean> {
    if (this.closed) {
      return false;
    }
    if (!input.assessment.eligible) {
      this.report(input.candidateId, input.toolName, 'ineligible', input.assessment.reason);
      return false;
    }
    if (this.candidates.has(input.candidateId)) {
      return false;
    }
    const context: SpeculativeCandidateContext = {
      toolName: input.toolName,
      args: input.args,
      operations:
        input.assessment.effect.kind === 'local_read'
          ? input.assessment.effect.resources
          : [],
      effect: input.assessment.effect,
    };
    if (!(await this.host.authorize(context))) {
      this.report(input.candidateId, input.toolName, 'ineligible', 'host_rejected');
      return false;
    }
    if (this.closed || this.candidates.has(input.candidateId)) {
      return false;
    }
    let resolveSettled: () => void = () => {};
    const settled = new Promise<void>((resolve) => {
      resolveSettled = resolve;
    });
    const candidate: SpeculativeCandidate = {
      candidateId: input.candidateId,
      toolName: input.toolName,
      context,
      policy: input.policy,
      controller: new AbortController(),
      state: 'queued',
      claimed: false,
      settled,
      resolveSettled,
    };
    this.candidates.set(input.candidateId, candidate);
    this.queue.push(candidate);
    this.drain();
    return true;
  }

  /**
   * 分发接缝认领：指纹一致才等待已算好的结果；证据复核/提交全部通过才交付，
   * 任一环节失败即丢弃候选并返回 undefined（调用方回退常规执行）
   * @param candidateId 工具调用 id
   * @param toolName 工具名
   * @param args 分发侧参数
   * @returns 交付产物或 undefined（回退）
   */
  async claim(
    candidateId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<SpeculativePhysicalOutcome | undefined> {
    const candidate = this.candidates.get(candidateId);
    if (!candidate || candidate.claimed) {
      return undefined;
    }
    // info 先占位认领：并发认领同一候选时只有首个能继续等待与提交
    candidate.claimed = true;
    const expectedFingerprint = createExecutionFingerprint(
      toolName,
      args,
      candidate.context.effect,
    );
    const admittedFingerprint = createExecutionFingerprint(
      candidate.toolName,
      candidate.context.args,
      candidate.context.effect,
    );
    if (expectedFingerprint !== admittedFingerprint) {
      this.discard(candidateId, 'fingerprint_mismatch');
      return undefined;
    }
    await candidate.settled;
    // info 等待期间候选可能被会话关闭/中止回收：已摘除或信号中止时不得再提交结果
    if (
      candidate.controller.signal.aborted ||
      this.candidates.get(candidateId) !== candidate
    ) {
      return undefined;
    }
    if (candidate.state !== 'completed' || !candidate.outcome) {
      this.discard(candidateId, candidate.failureReason ?? 'execution_failed');
      return undefined;
    }
    const evidence = candidate.outcome.evidence;
    if (this.host.validate && !(await this.host.validate(candidate.context, evidence))) {
      this.discard(candidateId, 'validation_failed');
      return undefined;
    }
    // info 校验阶段可能被中止：校验后再次确认候选仍有效
    if (
      candidate.controller.signal.aborted ||
      this.candidates.get(candidateId) !== candidate
    ) {
      return undefined;
    }
    let committed = candidate.outcome;
    if (candidate.policy.commit) {
      const replaced = await candidate.policy.commit(candidate.context, candidate.outcome);
      if (replaced) {
        committed = replaced;
      }
    }
    // info 提交回调前再确认：避免已中止的候选仍写入宿主状态
    if (
      candidate.controller.signal.aborted ||
      this.candidates.get(candidateId) !== candidate
    ) {
      return undefined;
    }
    if (this.host.commit && !(await this.host.commit(candidate.context, evidence))) {
      this.discard(candidateId, 'commit_rejected');
      return undefined;
    }
    this.candidates.delete(candidateId);
    this.report(candidateId, candidate.toolName, 'committed');
    return { result: committed.result };
  }

  /**
   * 丢弃候选（中止在途执行 + 宿主丢弃钩子 + 遥测）
   * @param candidateId 工具调用 id
   * @param reason 丢弃原因（遥测透出）
   */
  discard(candidateId: string, reason: string): void {
    const candidate = this.candidates.get(candidateId);
    if (!candidate) {
      return;
    }
    this.candidates.delete(candidateId);
    candidate.controller.abort();
    candidate.resolveSettled();
    this.host.discard?.(candidate.context, reason);
    this.report(candidateId, candidate.toolName, 'discarded', reason);
  }

  /**
   * 关闭协调器：未认领候选全部丢弃（流结束/中止时调用；幂等）
   * @param reason 关闭原因（遥测透出）
   */
  close(reason: string): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const candidateId of [...this.candidates.keys()]) {
      this.discard(candidateId, reason);
    }
  }

  /** 按并发上限从队列取候选启动（同步触发，异步执行） */
  private drain(): void {
    while (!this.closed && this.inFlight < this.maxInFlight && this.queue.length > 0) {
      const candidate = this.queue.shift();
      if (!candidate || !this.candidates.has(candidate.candidateId)) {
        continue;
      }
      this.start(candidate);
    }
  }

  /** 启动单个候选：证据捕获 → 暂存执行 → 结算（失败标记原因供认领回退） */
  private start(candidate: SpeculativeCandidate): void {
    this.inFlight += 1;
    candidate.state = 'running';
    void (async () => {
      try {
        let evidence: SpeculativeReadEvidence | undefined;
        if (this.host.captureEvidence) {
          evidence = await this.host.captureEvidence(
            candidate.context,
            candidate.controller.signal,
          );
          if (!evidence) {
            candidate.state = 'failed';
            candidate.failureReason = 'evidence_unavailable';
            return;
          }
        }
        const outcome = await candidate.policy.execute(
          candidate.context,
          candidate.controller.signal,
        );
        candidate.outcome = outcome.evidence ? outcome : { ...outcome, evidence };
        candidate.state = 'completed';
      } catch (err) {
        candidate.state = 'failed';
        candidate.failureReason = 'execution_error';
        this.report(
          candidate.candidateId,
          candidate.toolName,
          'failed',
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        candidate.resolveSettled();
        this.inFlight -= 1;
        this.drain();
      }
    })();
  }

  /** 遥测上报（未注入观测回调时零开销） */
  private report(
    candidateId: string,
    toolName: string,
    outcome: SpeculativeExecutionTelemetry['outcome'],
    reason?: string,
  ): void {
    this.onTelemetry?.({ candidateId, toolName, outcome, reason });
  }
}
