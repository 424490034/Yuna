/**
 * workflowContributionCore — 插件工作流贡献（contribution.workflow）的解析与运行态视图（纯核心）。
 *
 * 口径（承接设计 D7，按插件形态改形）：
 *   - 工作流以插件声明承载：id / name / description / trigger / phases / statusInjection /
 *     activationPrompt / skillsDir / hooksFile / setup
 *   - 声明非法一律 fail-loud 报错，但只跳过该条目，不影响插件其他贡献
 *   - 解析结果按「工作流」维度聚合，供 # 菜单（已初始化过滤）与激活层消费
 */

/** 工作流状态注入模板 */
export interface WorkflowStatusInjection {
  /** 状态行模板（支持占位符 {id} / {phase} / {change}） */
  template: string;
  /** 压缩恢复提示 */
  recoverHint: string | null;
}

/** 工作流 setup 步骤 */
export interface WorkflowSetupStep {
  /** 步骤 id */
  id: string;
  /** 执行模式（probe 幂等探测，其余为执行） */
  mode: 'probe' | 'command';
  /** 待执行命令 */
  command: string;
  /** 超时（毫秒） */
  timeoutMs: number;
}

/** 工作流 setup 声明 */
export interface WorkflowSetupSpec {
  /** 是否必需（失败是否阻断激活） */
  required: boolean;
  /** 步骤列表 */
  steps: WorkflowSetupStep[];
}

/** 单个插件声明的工流贡献 */
export interface WorkflowContribution {
  /** 工作流 id（唯一标识，供 `@workflow:<id>` 使用） */
  id: string;
  /** 展示名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 触发词（# 菜单匹配用，缺省取 id） */
  trigger: string;
  /** 阶段列表 */
  phases: string[];
  /** 状态注入 */
  statusInjection: WorkflowStatusInjection | null;
  /** 首轮激活提示词 */
  activationPrompt: string | null;
  /** 技能目录（相对插件根） */
  skillsDir: string | null;
  /** 钩子文件（相对插件根） */
  hooksFile: string | null;
  /** setup 声明 */
  setup: WorkflowSetupSpec | null;
  /** 来源插件 id */
  pluginId: string;
  /** 来源安装目录 */
  installDir: string;
}

/** 解析结论 */
export interface ParsedWorkflowContribution {
  /** 解析成功的工作流（单插件最多一个） */
  workflow: WorkflowContribution | null;
  /** 声明错误（fail-loud） */
  errors: string[];
}

/** 工作流 id 合法字符（小写字母、数字、连字符、下划线） */
const WORKFLOW_ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

/** setup 步骤缺省超时 */
const DEFAULT_STEP_TIMEOUT_MS = 120_000;

/**
 * 读取字符串字段（去空白）
 *
 * @param value 原始值
 * @returns 字符串或 null
 */
function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * 读取字符串数组（过滤非字符串与空值）
 *
 * @param value 原始值
 * @returns 字符串数组
 */
function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0);
}

/**
 * 解析状态注入段
 *
 * @param raw 原始值
 * @returns 状态注入或 null
 */
function parseStatusInjection(raw: unknown): WorkflowStatusInjection | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const template = readString(record.template);
  if (!template) {
    return null;
  }
  return { template, recoverHint: readString(record.recoverHint) };
}

/**
 * 解析 setup 段
 *
 * @param raw 原始值
 * @param errors 错误收集器
 * @returns setup 声明或 null
 */
function parseSetupSpec(raw: unknown, errors: string[]): WorkflowSetupSpec | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.steps) || record.steps.length === 0) {
    errors.push('contribution.workflow.setup.steps 必须是非空数组');
    return null;
  }
  const steps: WorkflowSetupStep[] = [];
  record.steps.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`contribution.workflow.setup.steps[${index}]：必须是对象`);
      return;
    }
    const step = item as Record<string, unknown>;
    const command = readString(step.command);
    if (!command) {
      errors.push(`contribution.workflow.setup.steps[${index}]：command 缺失`);
      return;
    }
    const timeout =
      typeof step.timeoutMs === 'number' && Number.isFinite(step.timeoutMs)
        ? Math.max(500, Math.floor(step.timeoutMs))
        : DEFAULT_STEP_TIMEOUT_MS;
    steps.push({
      id: readString(step.id) ?? `step-${index + 1}`,
      mode: step.mode === 'probe' ? 'probe' : 'command',
      command,
      timeoutMs: timeout,
    });
  });
  if (steps.length === 0) {
    return null;
  }
  return { required: record.required === true, steps };
}

/**
 * 解析单插件的工作流贡献
 *
 * @param params 原始声明与来源信息
 * @returns 解析结论
 */
export function parseWorkflowContribution(params: {
  /** 原始 workflow 声明 */
  raw: unknown;
  /** 来源插件 id */
  pluginId: string;
  /** 来源安装目录 */
  installDir: string;
}): ParsedWorkflowContribution {
  const errors: string[] = [];
  if (params.raw === undefined) {
    return { workflow: null, errors };
  }
  if (!params.raw || typeof params.raw !== 'object' || Array.isArray(params.raw)) {
    return { workflow: null, errors: ['contribution.workflow 必须是对象'] };
  }
  const record = params.raw as Record<string, unknown>;
  const id = readString(record.id);
  if (!id) {
    errors.push('contribution.workflow.id 缺失');
  } else if (!WORKFLOW_ID_PATTERN.test(id)) {
    errors.push(`contribution.workflow.id 非法（需小写字母/数字/连字符/下划线）：${id}`);
  }
  const phases = readStringArray(record.phases);
  if (phases.length === 0) {
    errors.push('contribution.workflow.phases 必须是非空数组');
  }
  if (errors.length > 0) {
    return { workflow: null, errors };
  }
  return {
    workflow: {
      id: id as string,
      name: readString(record.name) ?? (id as string),
      description: readString(record.description),
      trigger: readString(record.trigger) ?? (id as string),
      phases,
      statusInjection: parseStatusInjection(record.statusInjection),
      activationPrompt: readString(record.activationPrompt),
      skillsDir: readString(record.skillsDir) ?? readString(record.skills),
      hooksFile: readString(record.hooksFile) ?? readString(record.hooks),
      setup: parseSetupSpec(record.setup, errors),
      pluginId: params.pluginId,
      installDir: params.installDir,
    },
    errors,
  };
}

/**
 * 渲染状态行（占位符 {id} / {trigger} / {phase} / {change}）
 *
 * @param template 模板
 * @param values 占位值
 * @returns 渲染后的状态行
 */
export function renderStatusLine(
  template: string,
  values: { id: string; trigger: string; phase?: string; change?: string },
): string {
  return template
    .replace(/\{id\}/g, values.id)
    .replace(/\{trigger\}/g, values.trigger)
    .replace(/\{phase\}/g, values.phase ?? '')
    .replace(/\{change\}/g, values.change ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 工作流运行态视图（# 菜单消费） */
export interface WorkflowView {
  /** 工作流 id */
  id: string;
  /** 展示名 */
  name: string;
  /** 描述 */
  description: string | null;
  /** 触发词 */
  trigger: string;
  /** 阶段列表 */
  phases: string[];
  /** 是否已初始化（工作区启用清单命中） */
  initialized: boolean;
  /** 来源插件 id */
  pluginId: string;
  /** 来源安装目录 */
  installDir: string;
}

/**
 * 汇总工作流视图（按初始化清单过滤）
 *
 * @param workflows 全部已解析工作流
 * @param initializedIds 已初始化工作流 id 集合
 * @returns 视图列表（保持输入顺序）
 */
export function buildWorkflowViews(
  workflows: readonly WorkflowContribution[],
  initializedIds: ReadonlySet<string>,
): WorkflowView[] {
  return workflows.map((workflow) => ({
    id: workflow.id,
    name: workflow.name,
    description: workflow.description,
    trigger: workflow.trigger,
    phases: workflow.phases,
    initialized: initializedIds.has(workflow.id),
    pluginId: workflow.pluginId,
    installDir: workflow.installDir,
  }));
}

/**
 * 列出可用于 # 菜单的工作流（仅已初始化）
 *
 * @param views 全部视图
 * @returns 已初始化视图
 */
export function listActivatableWorkflows(views: readonly WorkflowView[]): WorkflowView[] {
  return views.filter((view) => view.initialized);
}
