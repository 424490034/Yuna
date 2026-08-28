// info 配置生成常量（受管键定义，用于清理时移除平台注入的键）

/** CLI 配置中由平台注入的 provider 前缀 */
export const CHERRY_PROVIDER_PREFIX = 'cherry-';

/** OpenCode 配置文件 $schema 地址 */
export const OPENCODE_SCHEMA = 'https://opencode.ai/config.json';

/** Claude Code 受管 env keys（写入与清理均以 AUTH_TOKEN 为准，同时清除 API_KEY 防遮蔽） */
export const CLAUDE_MANAGED_ENV_KEYS = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL_NAME',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL_NAME',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL_NAME',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'ENABLE_TOOL_SEARCH',
  'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS',
  'CLAUDE_CODE_EFFORT_LEVEL',
  'DISABLE_AUTOUPDATER',
  'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
  'CLAUDE_CODE_MAX_OUTPUT_TOKENS',
  'CLAUDE_CODE_DISABLE_BUNDLED_SKILLS',
  'DISABLE_COMPACT',
  'CLAUDE_CODE_DISABLE_1M_CONTEXT',
  'CLAUDE_CODE_MAX_CONTEXT_TOKENS',
  'CLAUDE_CODE_DISABLE_TERMINAL_TITLE',
  'DISABLE_EXTRA_USAGE_COMMAND',
  'CLAUDE_CODE_ATTRIBUTION_HEADER',
] as const;

/** Claude Code 受管顶层 keys */
export const CLAUDE_MANAGED_TOP_LEVEL_KEYS = ['attribution', 'effortLevel'] as const;

/** Claude Code 受管 permissions keys */
export const CLAUDE_MANAGED_PERMISSION_KEYS = ['defaultMode'] as const;

/** Codex 受管顶层 keys */
export const CODEX_MANAGED_TOP_LEVEL_KEYS = [
  'approval_policy',
  'sandbox_mode',
  'default_permissions',
  'model_reasoning_effort',
  'disable_response_storage',
  'personality',
  'model_verbosity',
  'model_context_window',
  'model_auto_compact_token_limit',
  'review_model',
] as const;

/** OpenCode 受管顶层 keys */
export const OPEN_CODE_MANAGED_TOP_LEVEL_KEYS = ['autoCompact', 'maxTurns', 'permission'] as const;

/** OpenCode 可写顶层 keys（configBlob 中可透传的选项） */
export const OPEN_CODE_WRITABLE_TOP_LEVEL_KEYS = ['autoCompact', 'permissionMode'] as const;

/** Gemini 受管 env keys（含版本号键：网关模式强制 v1beta，清理时一并移除避免残留） */
export const GEMINI_MANAGED_ENV_KEYS = [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_BASE_URL',
  'GOOGLE_GENAI_API_VERSION',
] as const;

/** Gemini 可写 settings keys（用户可编辑的受管 section -> keys） */
export const GEMINI_WRITABLE_SETTINGS_KEYS: Record<string, readonly string[]> = {
  general: ['vimMode', 'checkpointing', 'defaultApprovalMode'],
  ui: ['hideBanner'],
  privacy: ['usageStatisticsEnabled'],
};

/** Gemini 受管 settings keys（section -> keys） */
export const GEMINI_MANAGED_SETTINGS_KEYS: Record<string, readonly string[]> = {
  general: ['vimMode', 'checkpointing', 'defaultApprovalMode', 'preferredEditor'],
  ui: ['hideBanner'],
  privacy: ['usageStatisticsEnabled'],
  model: ['maxSessionTurns', 'compressionThreshold'],
  context: ['fileName', 'includeDirectories'],
  tools: ['exclude'],
  advanced: ['excludedEnvVars'],
};

/** Qwen 受管 settings keys（section -> keys） */
export const QWEN_MANAGED_SETTINGS_KEYS: Record<string, readonly string[]> = {
  general: ['vimMode', 'enableAutoUpdate', 'preferredEditor', 'outputLanguage', 'cleanupPeriodDays'],
  ui: ['hideBanner'],
  privacy: ['usageStatisticsEnabled'],
  tools: ['approvalMode'],
  permissions: ['autoMode'],
  context: ['fileName'],
};

/** Qwen 可写 settings keys（configBlob 中可透传的 section -> keys） */
export const QWEN_WRITABLE_SETTINGS_KEYS: Record<string, readonly string[]> = {
  general: ['vimMode', 'enableAutoUpdate'],
  ui: ['hideBanner'],
  privacy: ['usageStatisticsEnabled'],
  tools: ['approvalMode'],
  permissions: ['autoMode'],
};

/** Kimi 受管顶层 keys */
export const KIMI_MANAGED_TOP_LEVEL_KEYS = [
  'default_permission_mode',
  'default_plan_mode',
  'merge_all_available_skills',
  'telemetry',
] as const;

/** Kimi 可写顶层 keys（与受管键一致，用户可编辑） */
export const KIMI_WRITABLE_TOP_LEVEL_KEYS = KIMI_MANAGED_TOP_LEVEL_KEYS;

/** Kimi 可写 section keys（configBlob 中可透传的 section -> keys） */
export const KIMI_WRITABLE_SECTION_KEYS: Record<string, readonly string[]> = {
  thinking: ['enabled'],
  background: ['keep_alive_on_exit'],
  experimental: ['micro_compaction'],
};

/** Kimi 受管 section keys */
export const KIMI_MANAGED_SECTION_KEYS: Record<string, readonly string[]> = {
  thinking: ['enabled', 'effort'],
  loop_control: ['max_steps_per_turn', 'max_retries_per_step', 'reserved_context_size'],
  background: ['max_running_tasks', 'keep_alive_on_exit'],
  experimental: ['micro_compaction'],
};

// info Hermes api_key 走环境变量引用（真实密钥写在 .env，配置文件仅持引用防泄漏）
export const HERMES_API_KEY_ENV = 'YUNA_HERMES_API_KEY';

// info Hermes config.yaml model 段受管 keys（api_key 为 env 引用值）
export const HERMES_MANAGED_MODEL_KEYS = ['provider', 'default', 'base_url', 'api_key', 'api_mode'] as const;
