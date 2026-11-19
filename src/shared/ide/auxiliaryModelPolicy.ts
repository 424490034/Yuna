// info 辅助服务策略共享定义：judge / 辅助角色模型可限定为仅当前会话 provider，或整体关闭
// info 主进程消费与渲染层设置页共用同一份归一语义，避免两端规则漂移

/** 辅助服务策略项 id（agent 域） */
export const IDE_AUXILIARY_MODEL_POLICY_SETTING_ID = 'agent.auxiliaryModelPolicy';

/** 辅助服务策略模式：允许 / 仅当前会话 provider / 关闭 */
export type IdeAuxiliaryServiceMode = 'allow' | 'session-provider' | 'off';

/** 辅助服务类别：judge 判定 / 辅助角色模型 */
export type IdeAuxiliaryServiceKind = 'judge' | 'auxiliary';

/** 辅助服务策略配置 */
export interface IdeAuxiliaryModelPolicy {
  /** judge 类请求（自动思考分类 / 续跑判定 / 语义检索判官 / 旁路审阅） */
  judge: IdeAuxiliaryServiceMode;
  /** 辅助角色模型（标题 / 记忆 / 摘要 / 提交信息 / 翻译 / 格式清洗等） */
  auxiliary: IdeAuxiliaryServiceMode;
}

/** 缺省策略：全部允许（保持既有行为） */
export const DEFAULT_IDE_AUXILIARY_MODEL_POLICY: IdeAuxiliaryModelPolicy = {
  judge: 'allow',
  auxiliary: 'allow',
};

// info 合法模式白名单（归一化数据源）
const AUXILIARY_SERVICE_MODES: readonly IdeAuxiliaryServiceMode[] = [
  'allow',
  'session-provider',
  'off',
];

/**
 * 判定值是否为合法策略模式。
 * @param value 原始值
 * @returns 是否为合法模式
 */
export function isIdeAuxiliaryServiceMode(value: unknown): value is IdeAuxiliaryServiceMode {
  return (
    typeof value === 'string' &&
    AUXILIARY_SERVICE_MODES.includes(value as IdeAuxiliaryServiceMode)
  );
}

/**
 * 归一辅助服务策略：非对象回落缺省，非法模式逐项回落 allow。
 * @param raw 设置中的原始值
 * @returns 归一后的策略
 */
export function normalizeIdeAuxiliaryModelPolicy(raw: unknown): IdeAuxiliaryModelPolicy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY };
  }
  const record = raw as Record<string, unknown>;
  return {
    judge: isIdeAuxiliaryServiceMode(record.judge)
      ? record.judge
      : DEFAULT_IDE_AUXILIARY_MODEL_POLICY.judge,
    auxiliary: isIdeAuxiliaryServiceMode(record.auxiliary)
      ? record.auxiliary
      : DEFAULT_IDE_AUXILIARY_MODEL_POLICY.auxiliary,
  };
}

/**
 * 判定指定模式下目标 provider 是否可用：allow 恒可用，off 恒不可用，
 * session-provider 要求会话 provider 与目标 provider 均为非空且一致（未知时失败关闭）。
 * @param mode 策略模式
 * @param sessionProvider 当前会话 provider
 * @param targetProvider 辅助请求的目标 provider
 * @returns 是否允许发起辅助请求
 */
export function isIdeAuxiliaryProviderAllowed(
  mode: IdeAuxiliaryServiceMode,
  sessionProvider?: string,
  targetProvider?: string,
): boolean {
  if (mode === 'off') {
    return false;
  }
  if (mode === 'allow') {
    return true;
  }
  const session = sessionProvider?.trim().toLowerCase() ?? '';
  const target = targetProvider?.trim().toLowerCase() ?? '';
  return session !== '' && target !== '' && session === target;
}

/**
 * 判定某类辅助请求在当前策略下是否允许。
 * @param input 策略 / 类别 / provider 组合
 * @returns 是否允许
 */
export function isIdeAuxiliaryRequestAllowed(input: {
  /** 归一后的策略 */
  policy: IdeAuxiliaryModelPolicy;
  /** 辅助服务类别 */
  kind: IdeAuxiliaryServiceKind;
  /** 当前会话 provider */
  sessionProvider?: string;
  /** 辅助请求的目标 provider */
  targetProvider?: string;
}): boolean {
  return isIdeAuxiliaryProviderAllowed(
    input.policy[input.kind],
    input.sessionProvider,
    input.targetProvider,
  );
}

/**
 * 从设置根快照读取辅助服务策略（agent.auxiliaryModelPolicy）。
 * @param snapshot 设置根快照
 * @returns 归一后的策略（缺失或非法回落缺省）
 */
export function readIdeAuxiliaryModelPolicyFromSettings(snapshot: unknown): IdeAuxiliaryModelPolicy {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return { ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY };
  }
  const agent = (snapshot as Record<string, unknown>).agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return { ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY };
  }
  return normalizeIdeAuxiliaryModelPolicy(
    (agent as Record<string, unknown>).auxiliaryModelPolicy,
  );
}
