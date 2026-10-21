// info Claude 角色模型定义与配置工具函数（common/detailed 模式切换前端侧）
// info 与后端 src/main/utils/aiRuntime/codeCli/claudeModels.ts 保持一致

/** 详细模型角色：env 键为模型 id 与显示名 */
export const CLAUDE_DETAILED_MODEL_ROLES = [
  {
    roleKey: 'fable',
    model: 'ANTHROPIC_DEFAULT_FABLE_MODEL',
    name: 'ANTHROPIC_DEFAULT_FABLE_MODEL_NAME',
    supports1M: true,
  },
  {
    roleKey: 'opus',
    model: 'ANTHROPIC_DEFAULT_OPUS_MODEL',
    name: 'ANTHROPIC_DEFAULT_OPUS_MODEL_NAME',
    supports1M: true,
  },
  {
    roleKey: 'sonnet',
    model: 'ANTHROPIC_DEFAULT_SONNET_MODEL',
    name: 'ANTHROPIC_DEFAULT_SONNET_MODEL_NAME',
    supports1M: true,
  },
  {
    roleKey: 'haiku',
    model: 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
    name: 'ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME',
    supports1M: false,
  },
] as const;

/** 全部角色模型：详细模型 + subagent（独立 env 键，不计入 detailed 判定；无 name 键，与后端一致） */
export const CLAUDE_MODEL_ROLES = [
  ...CLAUDE_DETAILED_MODEL_ROLES,
  {
    roleKey: 'subagent',
    model: 'CLAUDE_CODE_SUBAGENT_MODEL',
    supports1M: true,
  },
] as const;

/** 角色模型 env 键全集（model + name，含 subagent） */
export const CLAUDE_MODEL_ENV_KEYS = CLAUDE_MODEL_ROLES.flatMap((role) =>
  'name' in role ? [role.model, role.name] : [role.model],
);

/** 详细角色模型 env 键全集（不含 subagent；detailed→common 切换仅剥这些键） */
export const CLAUDE_DETAILED_MODEL_ENV_KEYS = CLAUDE_DETAILED_MODEL_ROLES.flatMap((role) => [
  role.model,
  role.name,
]);

/** 角色中文标签 */
export const CLAUDE_ROLE_LABELS: Record<string, string> = {
  fable: 'Fable 模型',
  opus: 'Opus 模型',
  sonnet: 'Sonnet 模型',
  haiku: 'Haiku 模型',
  subagent: 'Subagent 模型',
};

/** 1M context 模型后缀 marker */
const ONE_M_MARKER = '[1M]';

/** 提取配置的 env 段（非对象时返回空对象） */
function getEnv(config: Record<string, unknown>): Record<string, unknown> {
  return config.env && typeof config.env === 'object' && !Array.isArray(config.env)
    ? (config.env as Record<string, unknown>)
    : {};
}

/** 剥离模型值的 1M marker 后缀 */
export function stripClaudeOneMMarker(value: string): string {
  const trimmed = value.trimEnd();
  if (trimmed.toLowerCase().endsWith(ONE_M_MARKER.toLowerCase())) {
    return trimmed.slice(0, -ONE_M_MARKER.length).trimEnd();
  }
  return value;
}

/** 模型值是否带 1M marker */
export function hasClaudeOneMMarker(value: string): boolean {
  return value.trimEnd().toLowerCase().endsWith(ONE_M_MARKER.toLowerCase());
}

/**
 * 设置/移除模型值的 1M marker 后缀。
 * marker 追加时不含分隔空格：CLI 只剥离 bracket token，带空格会在模型 id 尾部残留空格导致寻址失败。
 */
export function setClaudeOneMMarker(value: string, enabled: boolean): string {
  const base = stripClaudeOneMMarker(value).trim();
  return enabled ? `${base}${ONE_M_MARKER}` : base;
}

/** 配置是否已配置任意详细角色模型（subagent 独立键不计入） */
export function hasClaudeDetailedModels(config: Record<string, unknown>): boolean {
  const env = getEnv(config);
  return CLAUDE_DETAILED_MODEL_ROLES.some((role) => {
    const value = env[role.model];
    return typeof value === 'string' && stripClaudeOneMMarker(value).trim().length > 0;
  });
}

/** 从配置中剥离角色模型 env 键（detailed→common 切换用；保留 subagent 用户选择） */
export function stripClaudeDetailedModels(config: Record<string, unknown>): Record<string, unknown> {
  const env = getEnv(config);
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

/** 提取第一个有值的详细角色模型 raw id（detailed 模式的上下文模型） */
export function getClaudeContextModelId(config: Record<string, unknown>): string | undefined {
  const env = getEnv(config);
  for (const role of CLAUDE_DETAILED_MODEL_ROLES) {
    const value = env[role.model];
    if (typeof value === 'string') {
      const raw = stripClaudeOneMMarker(value).trim();
      if (raw) return raw;
    }
  }
  return undefined;
}
