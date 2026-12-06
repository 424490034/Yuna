/**
 * workflowRuntimeCore — 工作流运行时的 Node 解析顺序（纯核心，无 IO）。
 *
 * 顺序（设计中已确认）：环境变量覆盖 > 用户已装 Node > mise 托管 Node。
 * 每一步给出「是否命中 + 命中的可执行路径 + 说明」，由调用方按序探测。
 *
 * 约束：
 *   - 纯函数只做候选排序与选择，不触碰文件系统
 *   - 环境变量必须显式给出可用路径才算命中（空串/非法值跳过）
 */

/** 运行时来源 */
export type WorkflowRuntimeSource = 'env' | 'user' | 'mise';

/** 单个候选 */
export interface WorkflowRuntimeCandidate {
  /** 来源 */
  source: WorkflowRuntimeSource;
  /** 可执行文件路径（null 表示该来源未提供） */
  executable: string | null;
  /** 说明（诊断展示用） */
  detail: string;
}

/** 探测入参 */
export interface WorkflowRuntimeProbeInput {
  /** 环境变量给出的 Node 路径（如 YUNA_WORKFLOW_NODE） */
  envNode?: string | null;
  /** 用户已装 Node 探测结果（缺省表示未探测） */
  userNode?: string | null;
  /** mise 托管 Node 路径（缺省表示未就绪） */
  miseNode?: string | null;
}

/** 解析结果 */
export interface WorkflowRuntimeResolution {
  /** 生效来源（全部缺失为 null） */
  source: WorkflowRuntimeSource | null;
  /** 生效可执行路径 */
  executable: string | null;
  /** 全部候选（按优先级顺序，便于诊断展示为何落选） */
  candidates: WorkflowRuntimeCandidate[];
}

/**
 * 归一可执行路径（去空白；空值视为未提供）
 *
 * @param value 原始值
 * @returns 归一后的路径或 null
 */
function normalizeExecutable(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * 按三级顺序解析工作流运行时 Node
 *
 * @param input 各来源探测结果
 * @returns 解析结果
 */
export function resolveWorkflowRuntime(input: WorkflowRuntimeProbeInput): WorkflowRuntimeResolution {
  const candidates: WorkflowRuntimeCandidate[] = [
    {
      source: 'env',
      executable: normalizeExecutable(input.envNode),
      detail: '环境变量覆盖',
    },
    {
      source: 'user',
      executable: normalizeExecutable(input.userNode),
      detail: '用户已安装 Node',
    },
    {
      source: 'mise',
      executable: normalizeExecutable(input.miseNode),
      detail: 'mise 托管 Node',
    },
  ];
  const hit = candidates.find((candidate) => candidate.executable !== null);
  return {
    source: hit?.source ?? null,
    executable: hit?.executable ?? null,
    candidates,
  };
}

/**
 * 把解析结果渲染为可读说明（诊断面板用）
 *
 * @param resolution 解析结果
 * @returns 说明文本
 */
export function describeWorkflowRuntime(resolution: WorkflowRuntimeResolution): string {
  if (!resolution.source || !resolution.executable) {
    return '未找到可用的 Node 运行时（环境变量、用户安装、mise 均不可用）';
  }
  const hit = resolution.candidates.find((candidate) => candidate.source === resolution.source);
  return `使用${hit?.detail ?? resolution.source}：${resolution.executable}`;
}
