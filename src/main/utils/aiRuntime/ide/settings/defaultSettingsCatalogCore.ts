// info 核心设置目录：声明既有设置键的元数据，建立单一真源（默认值收敛）
import { registerSetting, lookupSetting, type SettingDefinition } from './settingsRegistryCore';
import { lspSettingDefinitions } from './lspSettings';
// info 反汇编设置叶子键
import { disassemblerSettingDefinitions } from './disassemblerSettingsCatalog';
// info 七期能力设置叶子键（默认关闭且安全）
import { phase7SettingDefinitions } from './phase7SettingsCatalog';
// info prompt 相关设置叶子键（contextFiles.extra / workspace.additionalDirectories）
import { promptSettingDefinitions } from '../../prompt/promptSettingsCatalog';
import {
  normalizeWaitWindowMs,
  WAIT_WINDOW_DEFAULT_MS,
  WAIT_WINDOW_SETTING_ID,
} from '../../../../../shared/ide/waitWindowSetting';
// info 辅助服务策略（judge / 辅助角色模型：允许 / 仅当前 provider / 关闭）
import {
  DEFAULT_IDE_AUXILIARY_MODEL_POLICY,
  IDE_AUXILIARY_MODEL_POLICY_SETTING_ID,
  normalizeIdeAuxiliaryModelPolicy,
} from '../../../../../shared/ide/auxiliaryModelPolicy';
import {
  normalizeAccountPoolsSetting,
  normalizeBlobBrokerSetting,
  normalizePrewalkImplementationSetting,
  normalizeSubagentWorkerSetting,
} from './runtimeSettingsNormalizeCore';
import { isModelDelegationTier } from '../prompts/modelPromptCore';
import { resolveIdleMaintenanceConfig } from '../session/sessionIdleMaintenanceCore';
import {
  normalizeServiceTierSetting,
  validateServiceTierSetting,
} from '../../core/serviceTierSettingsValidationCore';
import { SERVICE_TIER_INHERIT_VALUES } from '../../core/serviceTierTypes';
// info prompt-cache 保留策略配置面：值域与 per-agent 覆盖校验
import {
  CACHE_RETENTION_SETTING_VALUES,
  validateAgentCacheRetentionOverrides,
} from '../../core/cacheRetentionConfigCore';

// info 判断写入值是否为普通对象
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 每模型提示模板校验：键与值均为非空字符串
function validateModelPromptTemplates(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new Error('agent.modelPromptTemplates 必须为对象映射');
  }
  for (const [pattern, key] of Object.entries(value)) {
    if (!pattern.trim() || typeof key !== 'string' || !key.trim()) {
      throw new Error('agent.modelPromptTemplates 的键与值必须为非空字符串');
    }
  }
}

// info 每模型委派档位校验：键非空且档位取值合法
function validateModelDelegationTiers(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new Error('agent.modelDelegationTiers 必须为对象映射');
  }
  for (const [pattern, tier] of Object.entries(value)) {
    if (!pattern.trim() || !isModelDelegationTier(tier)) {
      throw new Error('agent.modelDelegationTiers 的键非空且档位必须为 eager/balanced/restrained/gated');
    }
  }
}

// info 非负整数钳制（非数字原样返回，交给类型校验报错）
function normalizeNonNegativeInt(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : value;
}

// info 正整数钳制（至少为 1；非数字原样返回）
function normalizePositiveInt(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.floor(value)) : value;
}

// info 知识库自动召回条数归一：0–10 的整数，0 表示关闭自动召回
function normalizeKnowledgeAutoRecallLimit(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(10, Math.max(0, Math.floor(value)))
    : value;
}

// info 知识库自动召回最低相关性归一：0–1 之间的数值
function normalizeKnowledgeAutoRecallMinScore(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : value;
}

// info 知识库自动召回字符预算归一：500–20000 的整数
function normalizeKnowledgeRecallMaxChars(value: unknown): unknown {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(20000, Math.max(500, Math.floor(value)))
    : value;
}

// info 空闲维护配置归一（阈值越界钳制；非对象原样返回交给类型校验）
function normalizeIdleMaintenance(value: unknown): unknown {
  return isPlainRecord(value) ? resolveIdleMaintenanceConfig(value) : value;
}

// info Responses WebSocket 设置归一（缺省关闭；超时与重连次数钳制到保守区间）
function normalizeResponsesWebSocket(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  return {
    enabled: value.enabled === true,
    idleTimeoutMs:
      typeof value.idleTimeoutMs === 'number' && Number.isFinite(value.idleTimeoutMs)
        ? Math.min(300000, Math.max(5000, Math.floor(value.idleTimeoutMs)))
        : 30000,
    fallbackEnabled: value.fallbackEnabled !== false,
    maxReconnect:
      typeof value.maxReconnect === 'number' && Number.isFinite(value.maxReconnect)
        ? Math.min(5, Math.max(0, Math.floor(value.maxReconnect)))
        : 2,
  };
}

// info Anthropic message-threads 设置归一（缺省关闭；失效重建缺省开启）
function normalizeAnthropicMessageThreads(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  return {
    enabled: value.enabled === true,
    rebuildOnInvalid: value.rebuildOnInvalid !== false,
  };
}

// info 单条流规则形状判定（名称非空，且正则/结构模式或判官问题至少一项）
function isStreamRuleRecord(value: unknown): value is Record<string, unknown> {
  if (!isPlainRecord(value) || typeof value.name !== 'string' || !value.name.trim()) {
    return false;
  }
  const hasPattern =
    typeof value.pattern === 'string'
      ? value.pattern.trim().length > 0
      : Array.isArray(value.pattern);
  const hasAst =
    typeof value.astCondition === 'string'
      ? value.astCondition.trim().length > 0
      : Array.isArray(value.astCondition);
  const hasQuestion = typeof value.question === 'string' && value.question.trim().length > 0;
  return hasPattern || hasAst || hasQuestion;
}

// info 流中规则设置校验（形状与关键字段类型）
function validateStreamRules(value: unknown): void {
  if (!isPlainRecord(value)) {
    throw new Error('agent.streamRules 必须为对象');
  }
  if (value.enabled !== undefined && typeof value.enabled !== 'boolean') {
    throw new Error('agent.streamRules.enabled 必须为布尔值');
  }
  if (value.rules !== undefined && !Array.isArray(value.rules)) {
    throw new Error('agent.streamRules.rules 必须为数组');
  }
  if (value.allowRules !== undefined && !Array.isArray(value.allowRules)) {
    throw new Error('agent.streamRules.allowRules 必须是数组');
  }
  if (value.builtinRules !== undefined && typeof value.builtinRules !== 'boolean') {
    throw new Error('agent.streamRules.builtinRules 必须为布尔值');
  }
  if (
    value.disabledRules !== undefined &&
    (!Array.isArray(value.disabledRules) ||
      value.disabledRules.some((item) => typeof item !== 'string'))
  ) {
    throw new Error('agent.streamRules.disabledRules 必须是字符串数组');
  }
  if (Array.isArray(value.rules)) {
    for (const rule of value.rules) {
      if (!isStreamRuleRecord(rule)) {
        throw new Error('agent.streamRules.rules 条目缺少名称或模式');
      }
    }
  }
}

// info 流中规则设置归一化（缺省关闭、仅保留形状合法规则、钳制缓冲参数）
function normalizeStreamRules(value: unknown): unknown {
  if (!isPlainRecord(value)) {
    return value;
  }
  const rules = Array.isArray(value.rules) ? value.rules.filter(isStreamRuleRecord) : [];
  const allowRules = Array.isArray(value.allowRules)
    ? value.allowRules.filter((item): item is string => typeof item === 'string')
    : undefined;
  // info 内置规则开关与禁用名单：保留设置，缺失时按默认（启用）由消费侧处理
  const disabledRules = Array.isArray(value.disabledRules)
    ? value.disabledRules
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : undefined;
  return {
    enabled: value.enabled !== false,
    rules,
    ...(allowRules ? { allowRules } : {}),
    ...(typeof value.builtinRules === 'boolean' ? { builtinRules: value.builtinRules } : {}),
    ...(disabledRules ? { disabledRules } : {}),
    ...(typeof value.holdbackChars === 'number'
      ? { holdbackChars: Math.max(0, Math.floor(value.holdbackChars)) }
      : {}),
    ...(typeof value.maxBufferChars === 'number'
      ? { maxBufferChars: Math.max(1, Math.floor(value.maxBufferChars)) }
      : {}),
  };
}

// info 核心设置声明（id / type / default / description）
const CORE_SETTINGS: readonly SettingDefinition[] = [
  // info 内核 LSP（8 项会话设置 + servers 映射，定义见 lspSettings）
  ...lspSettingDefinitions(),
  // info 反汇编后端与数据库生命周期
  ...disassemblerSettingDefinitions(),
  // info 七期能力设置（Eval/WebKit/专业工具/下载/预测/Tiny/Spotlight/OVNFS）
  ...phase7SettingDefinitions(),
  // info prompt 上下文设置（额外上下文文件与额外工作区目录）
  ...promptSettingDefinitions(),
  // info 等待窗口上限（根域 wait.windowMs；0=沿用默认，非法值归一为 0）
  {
    id: WAIT_WINDOW_SETTING_ID,
    type: 'number',
    default: WAIT_WINDOW_DEFAULT_MS,
    description: '后台等待窗口上限（毫秒；0=沿用默认）',
    normalize: normalizeWaitWindowMs,
  },
  // info 通用代理
  { id: 'agent.importThirdPartyConfigs', type: 'boolean', default: true, description: '导入第三方配置' },
  { id: 'agent.referencesEditable', type: 'boolean', default: true, description: '引用可编辑' },
  // info HTML 导出体积上限（默认 2 MiB；实际使用时会夹在允许区间内）
  { id: 'agent.htmlExportMaxBytes', type: 'number', default: 2 * 1024 * 1024, description: 'HTML 导出体积上限（字节）', normalize: normalizePositiveInt },
  // info 权限（三档与渲染层 getShellPermissionMode 词表一致：always/rules/ask_every_time）
  { id: 'agent.shellPermissionMode', type: 'enum', default: 'always', enumValues: ['always', 'rules', 'ask_every_time'], description: 'Shell 权限模式' },
  { id: 'agent.confirmShellCommands', type: 'boolean', default: false, description: '确认 shell 命令' },
  { id: 'agent.skipSafeShellCommandsConfirm', type: 'boolean', default: true, description: '安全命令免确认' },
  { id: 'agent.shouldAvoidPermissionPrompts', type: 'boolean', default: false, description: '避免权限提示' },
  // info 自动审批（实验，默认关闭）：规则内放行档下由审查模型批量裁决每次回复的工具调用
  { id: 'agent.autoReviewEnabled', type: 'boolean', default: false, description: '自动审批开关（实验）' },
  // info 工作区钩子（默认关闭；首次执行需会话内审批）
  { id: 'agent.hooksEnabled', type: 'boolean', default: false, description: '工作区钩子开关' },
  // info 隐藏密钥（默认关闭；开启后出站请求以稳定占位替换密钥，入站还原本实例占位）
  { id: 'agent.hideSecrets', type: 'boolean', default: false, description: '隐藏密钥', env: 'YUAN_HIDE_SECRETS' },
  // info 重启后台子代理复活策略（默认丢弃；resume 时按转录冷恢复）
  { id: 'agent.backgroundTaskRevive', type: 'enum', default: 'discard', enumValues: ['resume', 'discard'], description: '后台任务复活策略' },
  // info 错误上限
  { id: 'agent.maxConsecutiveMistakes', type: 'number', default: 5, description: '最大连续错误数', normalize: normalizeNonNegativeInt },
  { id: 'agent.mistakeLimitEnabled', type: 'boolean', default: true, description: '错误上限启用' },
  // info 后台
  { id: 'agent.workpoolMaxConcurrency', type: 'number', default: 4, description: 'workpool 并发上限', normalize: normalizePositiveInt },
  // info provider 并发上限（0=不限；环境变量优先），与行为设置面板默认值一致
  { id: 'agent.providerMaxConcurrency', type: 'number', default: 4, description: 'provider 并发上限', normalize: normalizeNonNegativeInt },
  // info 行为设置数值字段：单轮步数上限（0=不限制，未设置默认 50）
  { id: 'agent.maxToolRounds', type: 'number', default: 50, description: '单轮最大工具步数', normalize: normalizeNonNegativeInt },
  // info 整轮墙钟硬超时（毫秒；0=不限制，未设置默认 1 小时）
  { id: 'agent.roundHardTimeoutMs', type: 'number', default: 14_400_000, description: '单轮硬超时（毫秒）', normalize: normalizeNonNegativeInt },
  // info 工具审批空闲超时（毫秒；0=关闭，未设置默认关闭）
  { id: 'agent.toolApprovalIdleTimeoutMs', type: 'number', default: 0, description: '工具审批空闲超时（毫秒）', normalize: normalizeNonNegativeInt },
  // info ask 表单超时（秒；0=关闭，未设置默认关闭）
  { id: 'agent.askTimeoutSeconds', type: 'number', default: 0, description: 'ask 表单超时（秒）', normalize: normalizeNonNegativeInt },
  { id: 'agent.subagentCompletionProbe', type: 'boolean', default: true, description: '子代理完成度探测' },
  // info 子代理按调用模型（默认关闭；开启后 TaskCreate 才对外声明 model 字段）
  { id: 'agent.subagentPerCallModel', type: 'boolean', default: false, description: '子代理按调用模型' },
  // info 子代理排除 AGENTS.md（默认排除，保留 RULES/alwaysApply 规则）
  { id: 'agent.subagentExcludeAgentsMd', type: 'boolean', default: true, description: '子代理排除 AGENTS.md' },
  // info xd:// 传输
  { id: 'agent.xdevTools', type: 'boolean', default: true, description: 'xd:// 传输开关', env: 'YUAN_XDEV_TOOLS' },
  { id: 'agent.xdevDocs', type: 'enum', default: 'catalog', enumValues: ['inline', 'builtins', 'catalog'], description: '设备文档模式' },
  { id: 'agent.xdevInlineDevices', type: 'array', default: [], description: '内联设备名单' },
  // info edit 模式：缺省 sloppy（@@:open/@@:find/@@:rep），保留 hashline 兼容开关；magic 需配置 smol 角色或 agent.editMagicModel
  { id: 'agent.editMode', type: 'enum', default: 'sloppy', enumValues: ['sloppy', 'hashline', 'magic'], description: '编辑模式' },
  { id: 'agent.editMagicModel', type: 'string', default: '', description: 'magic 编辑辅助模型（条目 id）' },
  // info security:// 扫描结果读取开关（默认关闭；开启后可读本地预检扫描产物）
  { id: 'agent.securityEnabled', type: 'boolean', default: false, description: 'security:// 扫描结果开关' },
  // info vault:// Obsidian 库工具开关（默认关闭；开启且 CLI 可用时广告）
  { id: 'agent.vaultTools', type: 'boolean', default: false, description: 'vault:// Obsidian 库工具开关' },
  // info 提示缓存 TTL（short=5m；long=1h，需端点支持 extended-cache-ttl）
  { id: 'agent.promptCacheTtl', type: 'enum', default: 'short', enumValues: ['short', 'long'], description: '提示缓存 TTL' },
  // info 服务等级：按供应商族枚举，未知族/未知等级在写入时拒绝
  // info prompt-cache 保留配置：auto 跟随端点默认，short/long 指定 TTL，none 关闭断点
  { id: 'agent.cacheRetention', type: 'enum', default: 'auto', enumValues: [...CACHE_RETENTION_SETTING_VALUES], description: 'prompt-cache 保留策略' },
  // info 按 agent 精确名的稀疏覆盖：null 清除低优先项，非法值写入时拒绝
  {
    id: 'agent.cacheRetentionOverrides',
    type: 'record',
    default: {},
    description: '按 agent 精确名的缓存保留覆盖',
    validate: validateAgentCacheRetentionOverrides,
  },
  {
    id: 'agent.serviceTier',
    type: 'record',
    default: { openai: 'none', anthropic: 'none', google: 'none' },
    description: '按供应商族设置服务等级',
    normalize: normalizeServiceTierSetting,
    validate: validateServiceTierSetting,
  },
  // info 子调用服务等级：inherit 沿用主代理当前按族选择
  {
    id: 'agent.serviceTierSubagent',
    type: 'enum',
    default: 'inherit',
    enumValues: [...SERVICE_TIER_INHERIT_VALUES],
    description: '子调用服务等级（inherit 继承主代理）',
  },
  // info 顾问服务等级：inherit 沿用主代理当前按族选择
  {
    id: 'agent.serviceTierAdvisor',
    type: 'enum',
    default: 'inherit',
    enumValues: [...SERVICE_TIER_INHERIT_VALUES],
    description: '顾问服务等级（inherit 继承主代理）',
  },
  // info 命令执行通道能力开关（关闭时对应参数不暴露给模型）
  { id: 'agent.ptyChannelEnabled', type: 'boolean', default: true, description: 'pty 通道能力' },
  { id: 'agent.backgroundCommandEnabled', type: 'boolean', default: true, description: '后台化命令能力' },
  // info 命令截止时间全局上限（秒；0 = 无全局上限，先封顶再套单工具上下界）
  { id: 'agent.maxCommandTimeoutSec', type: 'number', default: 0, description: '命令截止时间全局上限（秒）', normalize: normalizeNonNegativeInt },
  // info 常驻服务能力（默认关闭）：开启后 run_command 可按名注册常驻服务
  { id: 'agent.serviceChannelEnabled', type: 'boolean', default: false, description: '常驻服务能力' },
  // info 常驻服务注册表条目数量上限
  { id: 'agent.serviceRegistryLimit', type: 'number', default: 16, description: '常驻服务条目上限', normalize: normalizePositiveInt },
  // info 成本闸两档美元预算（0=不限；会话档轮前判定，单日档跨日滚动）
  {
    id: 'agent.costGate',
    type: 'record',
    default: { currency: 'USD', sessionBudget: 0, dailyBudget: 0 },
    description: '成本闸预算（美元）',
  },
  // info blob 内容寻址外置（缺省关闭；关闭时持久化载荷行为与既有链路一致）
  {
    id: 'agent.blob',
    type: 'record',
    default: { enabled: false, ttlHours: 168 },
    description: 'blob 外置开关与引用保留窗口',
  },
  // info Responses WebSocket 传输（缺省关闭；关闭时保持 HTTP+SSE 既有链路）
  {
    id: 'agent.responsesWebSocket',
    type: 'record',
    default: { enabled: false, idleTimeoutMs: 30000, fallbackEnabled: true, maxReconnect: 2 },
    description: 'Responses WebSocket 传输（开关/空闲超时/失败回退/最大重连）',
    normalize: normalizeResponsesWebSocket,
  },
  // info Anthropic message-threads（缺省关闭；关闭时请求体零改变）
  {
    id: 'agent.anthropicMessageThreads',
    type: 'record',
    default: { enabled: false, rebuildOnInvalid: true },
    description: 'Anthropic message-threads（开关/失效重建）',
    normalize: normalizeAnthropicMessageThreads,
  },
  // info 图像外链托管（缺省关闭；关闭时出站图片仍按 base64 内联）
  {
    id: 'agent.blobBroker',
    type: 'record',
    default: {
      enabled: false,
      priority: ['provider-files', 'self-hosted'],
      providerFiles: { openai: true, anthropic: true },
      selfHosted: { endpoint: '', token: '', fieldName: 'file' },
      cacheCapacityBytes: 268435456,
      ttlHours: 168,
    },
    description: '图像外链托管（上传器优先级、自托管端点、缓存容量与 TTL）',
    normalize: normalizeBlobBrokerSetting,
  },
  // info 子代理 worker 线程（缺省关闭；maxWorkers=0 按系统资源自动取保守值）
  {
    id: 'agent.subagentWorker',
    type: 'record',
    default: { enabled: false, maxWorkers: 0, idleTimeoutMs: 60000 },
    description: '子代理 worker 线程执行（开关/并发上限/空闲回收）',
    normalize: normalizeSubagentWorkerSetting,
  },
  // info 每子代理账户池（缺省空表，未配置时选择行为不变）
  {
    id: 'agent.accountPools',
    type: 'record',
    default: { pools: {}, subagentPools: {} },
    description: '子代理账户池（池定义、默认池与子代理映射）',
    normalize: normalizeAccountPoolsSetting,
  },
  // info prewalk 实现即交接（缺省关闭）
  {
    id: 'agent.prewalkImplementation',
    type: 'record',
    default: { enabled: false },
    description: 'prewalk 实现判定门控（实现即交接模型切换）',
    normalize: normalizePrewalkImplementationSetting,
  },
  // info 按模型压缩触发阈值覆盖（缺省关闭；关闭时窗口档位表行为零漂移；渲染层设置 UI 挂起，设置文件手改可配）
  {
    id: 'agent.compactionModelThresholds',
    type: 'record',
    default: { enabled: false, entries: [] },
    description: '按模型压缩触发阈值覆盖（match 支持 id/provider/id 精确与 * 前缀）',
  },
  // info 常规历史摘要输出预算（0=未设置，沿用 min(0.8×reserve, 16384)）
  {
    id: 'compaction.summaryMaxTokens',
    type: 'number',
    default: 0,
    description: '常规历史摘要输出 token 预算（0=按预留自动派生）',
    normalize: normalizeNonNegativeInt,
  },
  // info handoff 生成墙钟超时（秒；0=关闭，超时按失败回落下一压缩方法）
  {
    id: 'compaction.handoffTimeoutSeconds',
    type: 'number',
    default: 0,
    description: 'handoff 生成超时（秒；0=关闭）',
    normalize: normalizeNonNegativeInt,
  },
  // info 每模型提示模板（模型子串 → 提示词目录 key；缺省空映射 = 不覆盖默认提示）
  {
    id: 'agent.modelPromptTemplates',
    type: 'record',
    default: {},
    description: '每模型提示模板（模型子串 → 提示词目录 key）',
    validate: validateModelPromptTemplates,
  },
  // info 每模型委派档位（模型子串 → eager/balanced/restrained/gated；缺省空映射 = 沿用全局档位）
  {
    id: 'agent.modelDelegationTiers',
    type: 'record',
    default: {},
    description: '每模型委派档位（模型子串 → 委派档位）',
    validate: validateModelDelegationTiers,
  },
  // info 稳定知识块（缺省关闭；关闭时播种/冻结/巩固桥接全链路空操作）
  {
    id: 'agent.stableKnowledge',
    type: 'boolean',
    default: false,
    description: '稳定知识块冻结注入开关',
  },
  // info 流中规则（缺省开启；在流式正文中匹配并纠偏，内置规则随开关生效）
  {
    id: 'agent.streamRules',
    type: 'record',
    default: { enabled: true, rules: [] },
    description: '流中规则（默认开启）',
    validate: validateStreamRules,
    normalize: normalizeStreamRules,
  },
  // info 意外停检测模式：none 关闭 / mechanical 仅恢复无可见正文的停 / smart 另用 judge 分类文本停
  {
    id: 'agent.unexpectedStopDetection',
    type: 'enum',
    default: 'mechanical',
    enumValues: ['none', 'mechanical', 'smart'],
    description: '意外停检测模式（缺省 mechanical）',
  },
  // info 受限目录审批升级（空数组不改变现状；命中即无论档位强制审批）
  { id: 'agent.restrictedFolders', type: 'array', default: [], description: '受限目录列表' },
  // info 记忆后端（互斥选择；缺省关闭）
  { id: 'memory.backend', type: 'enum', default: 'off', enumValues: ['off', 'local', 'mnemopi', 'hindsight'], description: '记忆后端' },
  // info mnemopi bank 作用域（缺省 per-project；非 per-project 才存在跨项目共享库）
  {
    id: 'memory.mnemopiScoping',
    type: 'enum',
    default: 'per-project',
    enumValues: ['per-project', 'global', 'per-project-tagged'],
    description: '记忆 bank 作用域',
  },
  // info 全局记忆写入开关（缺省关闭；显式打开后写入才允许 scope: global）
  { id: 'memory.globalScope', type: 'boolean', default: false, description: '全局记忆写入开关' },
  // info 知识库主动召回与回写设置（knowledge.* 点分键，消费方见 knowledgeRecallCore）
  {
    id: 'knowledge.autoRecallLimit',
    type: 'number',
    default: 3,
    description: '知识库自动召回最大条数（0 表示关闭自动召回）',
    normalize: normalizeKnowledgeAutoRecallLimit,
  },
  {
    id: 'knowledge.autoRecallMinScore',
    type: 'number',
    default: 0.2,
    description: '知识库自动召回最低归一相关性',
    normalize: normalizeKnowledgeAutoRecallMinScore,
  },
  {
    id: 'knowledge.recallMaxChars',
    type: 'number',
    default: 5000,
    description: '知识库自动召回字符预算上限',
    normalize: normalizeKnowledgeRecallMaxChars,
  },
  {
    id: 'knowledge.writebackPolicy',
    type: 'enum',
    default: 'conservative',
    enumValues: ['conservative', 'proactive'],
    description: '知识回写严谨模式',
  },
  {
    id: 'knowledge.writebackModelMode',
    type: 'enum',
    default: 'base-first',
    enumValues: ['base-first', 'session-only'],
    description: '知识回写模型选择模式（每库专用模型优先或一律跟随会话模型）',
  },
  // info 记忆注入/召回限额组（memoryScope.* 点分键，消费方为 resolveMemoryInjectionLimits）
  { id: 'memoryScope.summaryInjectionTokenLimit', type: 'number', default: 5000, description: '记忆摘要+沉淀教训共享注入 token 预算', normalize: normalizeNonNegativeInt },
  { id: 'memoryScope.injectionTokenLimit', type: 'number', default: 5000, description: '召回注入 token 上限', normalize: normalizeNonNegativeInt },
  { id: 'memoryScope.recallLimit', type: 'number', default: 8, description: '单次召回最大条数', normalize: normalizePositiveInt },
  { id: 'memoryScope.recallContextTurns', type: 'number', default: 3, description: '召回查询覆盖的上下文轮数', normalize: normalizePositiveInt },
  { id: 'memoryScope.recallMaxQueryChars', type: 'number', default: 4000, description: '召回查询文本最大字符数', normalize: normalizePositiveInt },
  { id: 'memoryScope.retainEveryNTurns', type: 'number', default: 4, description: '自动留存间隔轮数', normalize: normalizePositiveInt },
  // info 停轮自动学习（缺省关闭；开启后捕获经验写入记忆并生成受管技能）
  {
    id: 'agent.autolearn',
    type: 'record',
    default: { enabled: false, minToolCalls: 5 },
    description: '停轮自动学习（记忆经验 + 受管技能）',
  },
  // info 会话空闲维护（缺省 5 分钟；只做内存索引轻量清理，不触碰落盘写链）
  {
    id: 'agent.idleMaintenance',
    type: 'record',
    default: { enabled: true, idleMs: 5 * 60_000 },
    description: '会话空闲维护阈值（enabled/idleMs）',
    normalize: normalizeIdleMaintenance,
  },
  // info 多代理 IRC 总线开关（缺省启用；flat 键，cfg:// 可写）
  { id: 'irc.enabled', type: 'boolean', default: true, description: '多代理 IRC 总线' },
  // info 跨实例 agent mesh（缺省开启；显式 task.crossInstance=false 关闭，无实例通道时回退本实例）
  { id: 'task.crossInstance', type: 'boolean', default: true, description: '跨实例任务消息（默认开启）' },
  // info 旧版 mesh 开关键（保留兼容：显式 false 视为退出跨实例）
  { id: 'irc.mesh', type: 'boolean', default: false, description: '跨实例 agent mesh（旧键）' },
  // info 工具能力（浏览器引擎 + 登录态策略）
  { id: 'capabilities.browserEngine', type: 'enum', default: 'builtin', enumValues: ['builtin', 'external'], description: '浏览器引擎' },
  { id: 'capabilities.externalBrowserMode', type: 'enum', default: 'auto', enumValues: ['auto', 'dedicated'], description: '外置浏览器登录态策略' },
  // info TTS 朗读（/speak 与系统朗读宿主共享解析；voice/rate 未设置时回落环境变量）
  { id: 'tts.voice', type: 'string', default: '', description: '朗读音色' },
  { id: 'tts.rate', type: 'number', default: 0, description: '朗读语速' },
  // info 项目层 provider 启停过滤（默认关闭；仅项目/路径作用域显式启用时生效）
  { id: 'models.projectProviderFilterEnabled', type: 'boolean', default: false, description: '项目层 provider 过滤开关' },
  { id: 'models.projectDisabledProviders', type: 'array', default: [], description: '项目层禁用 provider 列表' },
  // info 扩展启停分层列表：禁用跨层追加，启用从禁用集合扣除（项目可重新启用全局禁用项）
  {
    id: 'extensions.disabledExtensions',
    type: 'array',
    default: [],
    merge: 'append',
    description: '禁用扩展 id 列表（全局/项目/路径层追加合并）',
  },
  {
    id: 'extensions.enabledExtensions',
    type: 'array',
    default: [],
    merge: 'append',
    description: '重新启用扩展 id 列表（优先于禁用列表，供项目重新启用全局禁用项）',
  },
  // info 辅助服务策略（judge / 辅助角色模型：允许 / 仅当前 provider / 关闭；缺省全部允许）
  {
    id: IDE_AUXILIARY_MODEL_POLICY_SETTING_ID,
    type: 'record',
    default: { ...DEFAULT_IDE_AUXILIARY_MODEL_POLICY },
    description: '辅助服务策略（judge/辅助模型：允许、仅当前 provider 或关闭）',
    normalize: normalizeIdeAuxiliaryModelPolicy,
  },
  // info 凭证类（脱敏）
  { id: 'openAI.apiKey', type: 'string', default: '', description: 'OpenAI API Key', credential: true },
  { id: 'anthropic.apiKey', type: 'string', default: '', description: 'Anthropic API Key', credential: true },
  { id: 'gemini.apiKey', type: 'string', default: '', description: 'Gemini API Key', credential: true },
];

// info 注册核心设置（幂等：已注册则跳过，支持应用多次启动装配）
export function registerCoreSettings(): void {
  for (const definition of CORE_SETTINGS) {
    if (!lookupSetting(definition.id)) {
      registerSetting(definition);
    }
  }
}

// info 核心设置 id 列表（测试/审计用）
export function coreSettingIds(): readonly string[] {
  return CORE_SETTINGS.map((definition) => definition.id);
}
