// info Claude 角色模型定义（detailed models env 键与 1M marker 处理）

/** 详细模型角色：写入 env 的模型 id 与显示名键 */
export const CLAUDE_DETAILED_MODEL_ROLES = [
  {
    roleKey: 'fable',
    model: 'ANTHROPIC_DEFAULT_FABLE_MODEL',
    name: 'ANTHROPIC_DEFAULT_FABLE_MODEL_NAME',
  },
  {
    roleKey: 'opus',
    model: 'ANTHROPIC_DEFAULT_OPUS_MODEL',
    name: 'ANTHROPIC_DEFAULT_OPUS_MODEL_NAME',
  },
  {
    roleKey: 'sonnet',
    model: 'ANTHROPIC_DEFAULT_SONNET_MODEL',
    name: 'ANTHROPIC_DEFAULT_SONNET_MODEL_NAME',
  },
  {
    roleKey: 'haiku',
    model: 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    name: 'ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME',
  },
] as const;

/** 全部角色模型：详细模型 + subagent */
export const CLAUDE_MODEL_ROLES = [
  ...CLAUDE_DETAILED_MODEL_ROLES,
  {
    roleKey: 'subagent',
    model: 'CLAUDE_CODE_SUBAGENT_MODEL',
  },
] as const;

/** 详细模型 env 键全集（model + name） */
export const CLAUDE_DETAILED_MODEL_ENV_KEYS = CLAUDE_DETAILED_MODEL_ROLES.flatMap((role) => [role.model, role.name]);

/** 模型 env 键全集（含 subagent） */
export const CLAUDE_MODEL_ENV_KEYS = CLAUDE_MODEL_ROLES.flatMap((role) => [role.model, 'name' in role ? role.name : '']).filter(Boolean);

/** 1M context 模型后缀 marker */
const ONE_M_MARKER = '[1M]';

/**
 * 剥离模型值的 1M marker 后缀。
 * 兼容带空格与不带空格两种历史写法：CLI 只剥离 bracket token，
 * 带空格的写法会在模型 id 尾部残留空格导致寻址失败，读侧统一归一。
 */
export function stripClaudeOneMMarker(value: string): string {
  const trimmed = value.trimEnd();
  if (trimmed.toLowerCase().endsWith(ONE_M_MARKER.toLowerCase())) {
    return trimmed.slice(0, -ONE_M_MARKER.length).trimEnd();
  }
  return value;
}

/** 配置是否已配置任意详细角色模型 */
export function hasClaudeDetailedModels(config: Record<string, unknown>): boolean {
  const env = config.env && typeof config.env === 'object' && !Array.isArray(config.env)
    ? (config.env as Record<string, unknown>)
    : {};
  return CLAUDE_DETAILED_MODEL_ROLES.some((role) => {
    const value = env[role.model];
    return typeof value === 'string' && stripClaudeOneMMarker(value).trim().length > 0;
  });
}

/** 从配置中剥离角色模型 env 键（detailed→common 切换用；保留 subagent 用户选择，语义不变） */
export function stripClaudeDetailedModels(config: Record<string, unknown>): Record<string, unknown> {
  const env = config.env && typeof config.env === 'object' && !Array.isArray(config.env)
    ? (config.env as Record<string, unknown>)
    : {};
  if (Object.keys(env).length === 0) return config;

  const nextEnv: Record<string, unknown> = { ...env };
  for (const key of CLAUDE_DETAILED_MODEL_ENV_KEYS) {
    delete nextEnv[key];
  }

  const nextConfig = { ...config };
  if (Object.keys(nextEnv).length > 0) nextConfig.env = nextEnv;
  else delete nextConfig.env;
  return nextConfig;
}

/**
 * 从 configBlob 提取合法角色模型 env 键（值须为非空字符串，name 键仅随对应 model 键保留）。
 * name 伴随键统一剥离 1M 标记：它承载展示名而非寻址 id，带标记会让 CLI 解析到不存在的模型名。
 */
export function collectClaudeDetailedModels(configBlob: Record<string, unknown> | undefined): Record<string, unknown> {
  const blob = configBlob && typeof configBlob === 'object' ? configBlob : {};
  const env = blob.env && typeof blob.env === 'object' && !Array.isArray(blob.env)
    ? (blob.env as Record<string, unknown>)
    : {};
  const nextEnv: Record<string, unknown> = {};
  for (const role of CLAUDE_MODEL_ROLES) {
    const value = env[role.model];
    if (typeof value === 'string' && stripClaudeOneMMarker(value).trim().length > 0) {
      nextEnv[role.model] = value;
      if ('name' in role) {
        const nameValue = env[role.name];
        if (typeof nameValue === 'string') {
          nextEnv[role.name] = stripClaudeOneMMarker(nameValue);
        }
      }
    }
  }
  return nextEnv;
}

/**
 * 是否配置了任意详细角色模型（subagent 独立键不计入）。
 * 角色模型存在时主模型键必须让位，否则主模型会覆盖角色模型导致角色配置失效。
 */
export function hasClaudeRoleModels(configBlob: Record<string, unknown> | undefined): boolean {
  return Object.keys(collectClaudeDetailedModels(configBlob)).length > 0;
}
