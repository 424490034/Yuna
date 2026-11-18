/**
 * 清理修复循环共享类型（ cleanse 管线最小 interface 集）
 * 其他模块（检查器发现/诊断解析）的输出结构以本文件为收敛基准
 */

/** 诊断严重级别（跨检查器输出格式归一后的枚举） */
export type CleanseSeverity = 'error' | 'warning' | 'info';

/** 一条可操作的诊断（检查器解析后的最小统一结构） */
export interface CleanseDiagnostic {
  /** 产生诊断的检查器标识（如 tsc / eslint / cargo-clippy） */
  checker: string;
  /** 诊断所属文件（项目级诊断缺省） */
  file?: string;
  /** 起始行（1 起） */
  line?: number;
  /** 起始列（1 起） */
  column?: number;
  /** 规则标识（如 no-unused-vars） */
  rule?: string;
  /** 严重级别 */
  severity: CleanseSeverity;
  /** 人类可读的问题描述 */
  message: string;
  /** 解析器给出的修复建议（可选） */
  suggestion?: string;
  /** 诊断对应语言（如 typescript / rust；缺省时按文件扩展名推断） */
  language?: string;
}

/** 诊断唯一键（去重与账目对账使用：文件:行:规则） */
export function diagnosticKey(diagnostic: CleanseDiagnostic): string {
  return `${diagnostic.file ?? ''}:${diagnostic.line ?? 0}:${diagnostic.rule ?? diagnostic.message}`;
}

/** 单文件诊断集合（调度永不跨批拆分同文件） */
export interface CleanseFileIssues {
  /** 文件路径（项目级诊断组缺省） */
  file?: string;
  /** 该文件全部诊断（按位置升序） */
  diagnostics: CleanseDiagnostic[];
  /** 修复负担权重（严重度加权求和） */
  weight: number;
}

/** 一个修复批次（按文件聚类的最小派发单元） */
export interface CleanseRepairBatch {
  /** 批次序号（从 0 起，轮内唯一） */
  index: number;
  /** 批内文件诊断组（组间文件不相交） */
  groups: CleanseFileIssues[];
  /** 批内全部诊断（打平便于执行器直接消费） */
  diagnostics: CleanseDiagnostic[];
  /** 批内诊断总数 */
  diagnosticCount: number;
  /** 批内字节估算量（消息长度求和） */
  bytes: number;
  /** 批内修复负担权重 */
  weight: number;
}

/** 批次装箱参数（诊断数/字节量双上限 + 并发上限） */
export interface CleanseBalanceOptions {
  /** 单批诊断数上限 */
  maxDiagnosticsPerBatch?: number;
  /** 单批字节估算上限 */
  maxBytesPerBatch?: number;
  /** 派发并发上限 */
  maxConcurrency?: number;
}

/** 单批修复执行结果（执行器注入接口的返回值） */
export interface CleanseBatchOutcome {
  /** 对应批次序号 */
  batchIndex: number;
  /** 是否执行成功（业务层失败也以 success=false 表达） */
  success: boolean;
  /** 执行器原始输出（可空） */
  output?: string;
  /** 失败原因（可空） */
  error?: string;
}

/** 修复批次执行器（注入接口：由子代理基建真实接线，测试注入 fake） */
export interface CleanseRepairExecutor {
  /** 执行一个修复批次；调度层保证并发不超过 maxConcurrency；worker 为分发器分配的代理序号 */
  run(batch: CleanseRepairBatch, worker?: number): Promise<CleanseBatchOutcome>;
  /**
   * 向仍持有文件所有权的原代理投递迟到诊断（同文件粘性 steer）。
   * 执行器未接真实子代理消息通道时不实现，分发器回退到释放后重派。
   */
  followUp?(worker: number, diagnostics: readonly CleanseDiagnostic[]): Promise<boolean>;
}

/** 批次分发汇总账目（一轮分发的结算结果） */
export interface CleanseDispatchResult {
  /** 全部批次结算结果（按派发顺序） */
  outcomes: CleanseBatchOutcome[];
  /** 失败批次序号列表（单批失败不影响他批） */
  failedBatches: number[];
  /** 是否因中止信号提前收队 */
  aborted: boolean;
}

/** 分发可选项（并发上限/进度回调/中止信号） */
export interface CleanseDispatchOptions {
  /** 并发上限（缺省 3） */
  maxConcurrency?: number;
  /** 所属轮次（进度事件携带，缺省 1） */
  round?: number;
  /** 进度事件回调（开始/完成成对上报） */
  onProgress?: (event: CleanseProgressEvent) => void;
  /** 中止信号（触发后不再派发新批次） */
  signal?: AbortSignal;
}

/** 进度事件（分批次与轮次两类，AG6 UI 直接消费） */
export type CleanseProgressEvent =
  | { type: 'batch-start'; round: number; batchIndex: number; totalBatches: number; activeBefore: number; activeAfter: number }
  | { type: 'batch-finish'; round: number; batchIndex: number; totalBatches: number; activeBefore: number; activeAfter: number; success: boolean }
  | { type: 'round-start'; round: number; totalDiagnostics: number }
  | { type: 'round-finish'; round: number; remaining: number; repaired: number };

/** 验证检查器描述（验证命令按语言分流的目标单元） */
export interface CleanseVerifyChecker {
  /** 检查器标识（与诊断 checker 字段同域） */
  checker: string;
  /** 对应语言（空串表示项目级通用检查） */
  language: string;
}

/** 验证执行器（注入接口：由检查器基建真实接线，测试注入 fake） */
export interface CleanseVerifyRunner {
  /** 重跑一个验证检查器并返回最新诊断列表 */
  run(checker: CleanseVerifyChecker): Promise<CleanseDiagnostic[]>;
}

/** 验证检查器失败记录（命令不可用/进程异常时保留可诊断上下文） */
export interface CleanseVerificationFailure {
  /** 验证检查器名 */
  checker: string;
  /** 对应语言 */
  language: string;
  /** 失败原因 */
  error: string;
  /** 失败时待验证的诊断快照（保留上下文，供报告定位） */
  diagnostics: CleanseDiagnostic[];
}

/** 单轮闭环结果（修复账目 + 残留快照） */
export interface CleanseRoundResult {
  /** 轮次序号（从 1 起） */
  round: number;
  /** 本轮派发的全部批次 */
  dispatched: CleanseRepairBatch[];
  /** 本轮分发结算账目 */
  dispatch: CleanseDispatchResult;
  /** 本轮验证后确认已修复的诊断列表 */
  repaired: CleanseDiagnostic[];
  /** 本轮验证后仍残留的诊断列表 */
  remaining: CleanseDiagnostic[];
  /** 本轮验证检查器失败记录（存在即停止重试） */
  verificationFailures?: CleanseVerificationFailure[];
  /** 本轮修复范围越界记录（存在即立即停止后续轮次） */
  scopeViolations?: string[];
}

/** 整个循环的终态（收敛/未收敛/中止） */
export type CleanseLoopStatus = 'clean' | 'unresolved' | 'aborted';

/** 修复循环最终汇总（AG6 报告卡数据源） */
export interface CleanseLoopSummary {
  /** 终态：clean 全过 / unresolved 仍有残留 / aborted 中途取消 */
  status: CleanseLoopStatus;
  /** 本次循环实际参与修复的初始诊断快照（流式收集时为首轮收集结果） */
  initialDiagnostics: CleanseDiagnostic[];
  /** 实际执行的轮次明细 */
  rounds: CleanseRoundResult[];
  /** 最后一轮验证后的残留诊断（最终账目） */
  remainingDiagnostics: CleanseDiagnostic[];
  /** 无法定位到行而未参与派发的诊断（单独呈现，不计入已修复） */
  unlocatableDiagnostics: CleanseDiagnostic[];
  /** 累计派发批次数 */
  totalBatchesDispatched: number;
  /** 循环结束后的语言分布（供下一轮验证分流复用） */
  languages: string[];
}
