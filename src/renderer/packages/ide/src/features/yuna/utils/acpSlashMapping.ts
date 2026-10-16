// info Agent 原生斜杠命令映射：把 ACP available_commands 归一为 composer 斜杠命令项
// info 兼容 HTTP 形状（command/hint/completion_behavior）与 SDK 形状（name/input.hint/_meta.completion_behavior）

// info 补全行为：normal 常规补全 / neutral_tip_on_empty 空输入时中性提示
export type SlashCommandCompletionBehavior = 'normal' | 'neutral_tip_on_empty';

// info ACP 命令原始形状（HTTP 与 SDK 两形状字段并存）
export interface AcpSlashCommandSource {
  // info 命令名（HTTP 形状）
  command?: string;
  // info 命令名（SDK 形状）
  name?: string;
  // info 描述
  description?: string;
  // info 输入提示（HTTP 形状）
  hint?: string;
  // info 输入提示（SDK 形状）
  input?: { hint?: string };
  // info 补全行为（HTTP 形状，snake/camel）
  completion_behavior?: string;
  completionBehavior?: string;
  // info 空输入提示码（HTTP 形状，snake/camel）
  empty_turn_tip_code?: string;
  emptyTurnTipCode?: string;
  // info 空输入提示参数（HTTP 形状，snake/camel）
  empty_turn_tip_params?: Record<string, unknown>;
  emptyTurnTipParams?: Record<string, unknown>;
  // info 扩展元数据（SDK 形状）
  _meta?: {
    completion_behavior?: unknown;
    empty_turn_tip_code?: string;
    empty_turn_tip_params?: Record<string, unknown>;
  };
}

// info 归一后的斜杠命令项（composer 消费）
export interface AcpSlashCommandItem {
  // info 命令名（不含前导斜杠）
  name: string;
  // info 描述
  description?: string;
  // info 命令类型（模板）
  kind: 'template';
  // info 来源标识（固定 acp）
  source: 'acp';
  // info 选中行为（插入）
  selectionBehavior: 'insert';
  // info 输入提示
  hint?: string;
  // info 补全行为
  completionBehavior?: SlashCommandCompletionBehavior;
  // info 空输入提示码
  emptyTurnTipCode?: string;
  // info 空输入提示参数
  emptyTurnTipParams?: Record<string, unknown>;
}

// info 判定是否为对象
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判定是否为 HTTP 形状（含 command 字段）
function isHttpCommand(source: AcpSlashCommandSource): boolean {
  return typeof source.command === 'string';
}

// info 归一补全行为（仅接受两种白名单值）
function normalizeCompletionBehavior(value: unknown): SlashCommandCompletionBehavior | undefined {
  if (value === 'normal' || value === 'neutral_tip_on_empty') {
    return value;
  }
  return undefined;
}

// info 取输入提示
function getHint(source: AcpSlashCommandSource): string | undefined {
  if (isHttpCommand(source)) {
    return typeof source.hint === 'string' ? source.hint : undefined;
  }
  return typeof source.input?.hint === 'string' ? source.input.hint : undefined;
}

// info 取补全行为
function getCompletionBehavior(source: AcpSlashCommandSource): SlashCommandCompletionBehavior | undefined {
  if (isHttpCommand(source)) {
    return normalizeCompletionBehavior(source.completion_behavior ?? source.completionBehavior);
  }
  return normalizeCompletionBehavior(source._meta?.completion_behavior);
}

// info 取空输入提示码
function getEmptyTurnTipCode(source: AcpSlashCommandSource): string | undefined {
  if (isHttpCommand(source)) {
    const value = source.empty_turn_tip_code ?? source.emptyTurnTipCode;
    return typeof value === 'string' ? value : undefined;
  }
  return typeof source._meta?.empty_turn_tip_code === 'string' ? source._meta.empty_turn_tip_code : undefined;
}

// info 取空输入提示参数
function getEmptyTurnTipParams(source: AcpSlashCommandSource): Record<string, unknown> | undefined {
  if (isHttpCommand(source)) {
    const value = source.empty_turn_tip_params ?? source.emptyTurnTipParams;
    return isObject(value) ? value : undefined;
  }
  return isObject(source._meta?.empty_turn_tip_params) ? source._meta.empty_turn_tip_params : undefined;
}

// info 取命令名（command 优先，name 回退）
function resolveName(source: AcpSlashCommandSource): string {
  const value = source.command ?? source.name;
  return typeof value === 'string' ? value.trim() : '';
}

// info 映射单条命令（无名返回 null）
export function mapAcpCommandToSlashCommand(source: AcpSlashCommandSource): AcpSlashCommandItem | null {
  const name = resolveName(source);
  if (!name) {
    return null;
  }
  const hint = getHint(source);
  const completionBehavior = getCompletionBehavior(source);
  const emptyTurnTipCode = getEmptyTurnTipCode(source);
  const emptyTurnTipParams = getEmptyTurnTipParams(source);
  return {
    name,
    description: typeof source.description === 'string' ? source.description : undefined,
    kind: 'template',
    source: 'acp',
    selectionBehavior: 'insert',
    ...(hint ? { hint } : {}),
    ...(completionBehavior ? { completionBehavior } : {}),
    ...(emptyTurnTipCode ? { emptyTurnTipCode } : {}),
    ...(emptyTurnTipParams ? { emptyTurnTipParams } : {}),
  };
}

// info 映射命令列表（跳过无名项）
export function mapAcpCommandsToSlashCommands(
  commands: readonly AcpSlashCommandSource[],
): AcpSlashCommandItem[] {
  const out: AcpSlashCommandItem[] = [];
  for (const source of commands) {
    const mapped = mapAcpCommandToSlashCommand(source);
    if (mapped) {
      out.push(mapped);
    }
  }
  return out;
}
