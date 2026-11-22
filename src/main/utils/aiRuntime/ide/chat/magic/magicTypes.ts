/**
 * magicTypes — magic edit 公共类型与错误。
 *
 * magic 模式把「用自然语言描述的改动」交给辅助模型，由辅助模型产出逐行操作，
 * 再编译成一次精确替换后落盘。本模块只放跨子模块共享的类型，不含执行逻辑。
 */

/** 一次精确替换（编译产物）：old_string 必须在快照中唯一出现 */
export interface MagicReplaceEdit {
  /** 被替换的原文 */
  old_string: string;
  /** 替换后的新文 */
  new_string: string;
}

/** 辅助模型一次回复 */
export interface MagicModelReply {
  /** 回复正文 */
  text: string;
  /** 是否因输出上限被截断 */
  truncated: boolean;
}

/** 辅助模型完成器（一次请求一次回复；生产实现走真实 provider；signal 为跨尝试总预算截止） */
export type MagicCompleter = (
  request: string,
  maxTokens: number,
  signal?: AbortSignal,
) => Promise<MagicModelReply>;

/** 单文件成功应用的结果 */
export interface MagicApplyOutcome {
  /** 真实 unified diff（渲染层展示修改卡） */
  diff: string;
}

/** 逐文件结果（与本地 edit 结果 details.perFileResults 同形） */
export interface MagicPerFileResult {
  /** 目标文件路径 */
  path: string;
  /** 真实 diff（失败为空） */
  diff: string;
  /** 是否失败 */
  isError?: boolean;
  /** 失败原因（逐文件失败汇总用） */
  errorText?: string;
  /** 首个变更行号（可选） */
  firstChangedLine?: number;
}

/** magic 运行时来源（原生 worker 或本地完成器） */
export interface MagicRuntimeInfo {
  /** native=worker 原生 magic；local=本地完成器 */
  mode: 'native' | 'local';
  /** 回退或本地模式的明确原因 */
  reason?: string;
  /** 探测到的 worker 引擎版本 */
  engineVersion?: string;
  /** 原生执行失败后改用本地完成器的逐文件说明 */
  fallbacks?: string[];
}

/** magic 工具结果（与本地 edit 工具结果形状兼容） */
export interface MagicToolResult {
  /** 模型可见内容块 */
  content: Array<{ type: 'text'; text: string }>;
  /** 结构化详情 */
  details: {
    /** 聚合 diff */
    diff: string;
    /** 逐文件结果 */
    perFileResults: MagicPerFileResult[];
    /** 运行时来源与回退原因 */
    runtime?: MagicRuntimeInfo;
  };
  /** 仅当全部文件都失败时为 true */
  isError?: boolean;
}

/** worker 原生 magic 单次调用（返回值由本地解析，避免信任未校验结构） */
export type MagicNativeRunner = (input: string, signal?: AbortSignal) => Promise<unknown>;

/** worker 原生 magic 探测与执行入口 */
export interface MagicWorkerRuntime {
  /** worker 引擎版本（探测失败时缺省） */
  engineVersion?: string;
  /** 版本探测失败原因 */
  probeError?: string;
  /** 原生 magic 执行入口 */
  runNative?: MagicNativeRunner;
}

/** magic 编辑错误（携带模型可读原因） */
export class MagicEditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MagicEditError';
  }
}
