/** 与主进程 `settingsStore` 中 `agent` 字段结构一致（供设置 UI 使用） */

/** global = 只读继承自宿主平台（乐享ai 全局 MCP/Skills 洋葱圈内圈） */
import type { PriceCurrency } from '../vendor/shared/ide/petPricing';

export type AgentItemOrigin = 'user' | 'project' | 'global';
export type AgentMemoryScope = 'user' | 'project' | 'local';

export type AgentRuleScope = 'always' | 'glob' | 'manual';

/** 模型回退触发策略（与主进程 fallbackChainCore 一致） */
export type RetryFallbackOn = 'any' | 'usage-limit' | 'except-usage-limit';

export type AgentRule = {
	id: string;
	name: string;
	content: string;
	scope: AgentRuleScope;
	/** scope === 'glob' 时：相对路径 glob（如 ** / *.ts，无空格） */
	globPattern?: string;
	enabled: boolean;
	/** user = 所有项目；project = 当前仓库 */
	origin?: AgentItemOrigin;
};

export type AgentSkill = {
	id: string;
	name: string;
	description: string;
	/** 技能标识；也可配合仓库 `.yuna/skills/<slug>/SKILL.md` */
	slug: string;
	content: string;
	enabled?: boolean;
	origin?: AgentItemOrigin;
	/** 工作区内 SKILL.md 相对路径（正斜杠）；由磁盘扫描填充，用于打开文件与删除目录 */
	skillSourceRelPath?: string;
	/** 包含该 SKILL.md 的真实目录；用于解析 Skill 内相对资源 */
	skillBaseDirAbs?: string;
	/** 插件来源展示名称；存在时代表该项由已安装插件只读提供 */
	pluginSourceName?: string;
	/** 插件内相对路径（正斜杠） */
	pluginSourceRelPath?: string;
	/** 插件真实根目录；用于解析 ${CLAUDE_PLUGIN_ROOT} 与插件级资源 */
	pluginRootAbs?: string;
	/** 插件贡献类型 */
	pluginSourceKind?: 'skill' | 'agent';
};

export type AgentSubagent = {
	id: string;
	name: string;
	description: string;
	instructions: string;
	memoryScope?: AgentMemoryScope;
	enabled?: boolean;
	origin?: AgentItemOrigin;
	pluginSourceName?: string;
	pluginSourceRelPath?: string;
};

export type AgentCommand = {
	id: string;
	name: string;
	/** 展示在斜杠菜单与命令列表中；可选 */
	description?: string;
	/** 不含 /，如 plan 匹配消息开头的 `/plan` */
	slash: string;
	/** 可用 {{args}} 表示去掉 /slash 后的正文 */
	body: string;
	/** `template` = 传统宏展开；`prompt` = 将 body 当作按需注入的命令说明 */
	invocation?: 'template' | 'prompt';
	origin?: AgentItemOrigin;
	pluginSourceName?: string;
	pluginSourceRelPath?: string;
	commandBaseDirAbs?: string;
	pluginRootAbs?: string;
};

/** 与当前权限行为枚举保持一致 */
export type ToolPermissionBehavior = 'allow' | 'deny' | 'ask';

export type AgentToolPermissionRule = {
	/** 列表编辑用稳定 id；旧配置可省略，加载时会补全 */
	id?: string;
	behavior: ToolPermissionBehavior;
	toolName: string;
	ruleContent?: string;
};

export type AgentMemoryExtractionSettings = {
	enabled?: boolean;
	minNonSystemMessagesBeforeFirst?: number;
	minNonSystemMessagesBetween?: number;
	minToolCallsBetween?: number;
};

/** 停轮自动学习设置（缺省关闭） */
export type AgentAutolearnSettings = {
	/** 总开关 */
	enabled?: boolean;
	/** 生成受管技能的最低工具调用数 */
	minToolCalls?: number;
};

export type TeamRoleType = 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
export type TeamSource = 'builtin' | 'custom';
export type TeamPresetId = 'engineering' | 'planning' | 'design';

export type TeamExpertConfig = {
	id: string;
	name: string;
	roleType: TeamRoleType;
	assignmentKey?: string;
	systemPrompt: string;
	preferredModelId?: string;
	allowedTools?: string[];
	enabled?: boolean;
};

export type TeamSettings = {
	source?: TeamSource;
	experts?: TeamExpertConfig[];
	useDefaults?: boolean;
	/** @deprecated 并行度由 Team Lead 的任务依赖与就绪队列决定，保留仅兼容旧配置 */
	maxParallelExperts?: number;
	presetId?: TeamPresetId;
	/** 切换团队模板时按 preset 缓存角色列表（含模型等），切回时可恢复 */
	presetExpertSnapshots?: Partial<Record<TeamPresetId, TeamExpertConfig[]>>;
	/** 内置团队的全局模型；未设置时回退到当前会话所选模型 */
	builtinGlobalModelId?: string;
	/** 内置团队按角色覆盖模型；未命中时回退到 builtinGlobalModelId */
	builtinExpertModelOverrides?: Record<string, string>;
	/** Lead 出方案后先等用户确认再派发专家；默认值随 preset 决定 */
	requirePlanApproval?: boolean;
	/** 执行前先让评审专家评估需求/方案；默认值随 preset 决定（engineering 默认 false） */
	enablePreflightReview?: boolean;
	/** 可选的规划评审专家；为空时复用 reviewer */
	planReviewer?: TeamExpertConfig | null;
	/** 可选的交付评审专家；为空时复用 reviewer */
	deliveryReviewer?: TeamExpertConfig | null;
	/** 启用简单目标短路优化：当用户请求明显是单轮简单问题时，直接让 Team Lead 回答而不走完整 Planning */
	enableSimpleGoalShortCircuit?: boolean;
	/** 执行阶段任务调度策略：fifo | round-robin | least-busy | dependency-first | capability-match */
	taskSchedulingStrategy?: 'fifo' | 'round-robin' | 'least-busy' | 'dependency-first' | 'capability-match';
};

/** 辅助角色模型配置（标题/记忆/摘要各自指定模型条目 id；空 = 继承会话模型，与主进程 ideRoleModels 一致） */
export type RoleModelSettings = {
	title?: string;
	memory?: string;
	summary?: string;
	/** 朗读口语化改写（/speak 与消息朗读；未配置回退 summary 与默认模型） */
	speech?: string;
	/** 智能 commit 信息生成 */
	commit?: string;
	/** 旁路审阅 advisor（第二模型逐轮审阅主模型动作，产出分级旁注） */
	advisor?: string;
	/** 续跑判定 judge（单轮 yes/no 判定「声称要做却停住」，命中即自动续跑） */
	judge?: string;
	/** 视觉兜底 vision（主模型不支持图片时，含图轮临时切换到该多模态模型，下轮自动回归） */
	vision?: string;
	/** 市场技能内容翻译 */
	translate?: string;
	/** 文档格式清洗（转换前/后仅规范格式，不改写正文） */
	formatClean?: string;
	/** 文档内容美化（转换前把正文重构为目标格式友好的大纲；未配置回退 formatClean 与默认模型） */
	formatBeautify?: string;
	/** 计划模式角色（进入 plan 切换，退出恢复；未配置回落会话模型） */
	plan?: string;
	/** 实现档（prewalk 判定为「实现」后，下一轮切换到该角色模型；未配置保持会话模型） */
	implement?: string;
	/** 外部插件专用模型（dsh 外部插件对话缺省，投影 cordis agentDefaultModel；未配置跟随 IDE 默认账号） */
	plugin?: string;
};

/** 辅助角色模型键白名单（settings:get 回显逐键归一的数据源；新增角色必须同步此处） */
export const ROLE_MODEL_SETTING_KEYS: readonly (keyof RoleModelSettings)[] = [
	'plugin',
	'title',
	'memory',
	'summary',
	'speech',
	'commit',
	'advisor',
	'judge',
	'vision',
	'translate',
	'formatClean',
	'formatBeautify',
	'plan',
	'implement',
];

/**
 * 归一化 settings:get 回显的 roleModels 域：只保留合法角色键，
 * 字符串剥空白，空值与非字符串丢弃（=继承会话模型）。
 */
export function normalizeRoleModelSettings(raw: unknown): RoleModelSettings {
	if (!raw || typeof raw !== 'object') {
		return {};
	}
	const input = raw as Record<string, unknown>;
	const out: RoleModelSettings = {};
	for (const key of ROLE_MODEL_SETTING_KEYS) {
		const value = input[key];
		if (typeof value === 'string' && value.trim()) {
			out[key] = value.trim();
		}
	}
	return out;
}

/** Bash 执行权限三档（与 Composer 下拉、设置页一致） */
export type ShellPermissionMode = 'always' | 'rules' | 'ask_every_time';

/** 成本闸两档预算（与主进程 costGateCore.CostGateBudgets 同构；金额按全局币种；0=不限） */
export type AgentCostGateSettings = {
	/** 预算币种（全局统计币种） */
	currency?: PriceCurrency;
	/** 单会话累计预算（0=不限） */
	sessionBudget?: number;
	/** 单日跨会话预算（跨日滚动重置；0=不限） */
	dailyBudget?: number;
};

/** blob 附件外置设置（与主进程 blobRegistryCore.BlobExternalizationConfig 同构） */
export type AgentBlobSettings = {
	/** 是否启用外置（缺省 false：关闭时持久化载荷行为不变） */
	enabled?: boolean;
	/** 引用保留窗口（小时；活跃引用续期，缺省 168） */
	ttlHours?: number;
};

/** 图像外链托管上传器标识（与主进程 blobBroker/types 同构） */
export type AgentBlobBrokerUploaderId = 'provider-files' | 'self-hosted' | 'anonymous';

/** 图像外链托管设置（与主进程 blobBroker/settings 同构） */
export type AgentBlobBrokerSettings = {
	/** 总开关（缺省关闭） */
	enabled?: boolean;
	/** 上传器优先级（按顺序尝试） */
	priority?: AgentBlobBrokerUploaderId[];
	/** provider 原生 files 上传开关 */
	providerFiles?: { openai?: boolean; anthropic?: boolean };
	/** 自托管 HTTP 上传器设置 */
	selfHosted?: { endpoint?: string; token?: string; fieldName?: string };
	/** 缓存容量上限（字节；0=不限） */
	cacheCapacityBytes?: number;
	/** 缓存保留窗口（小时；0=不过期） */
	ttlHours?: number;
};

/** 按模型压缩阈值覆盖单条目（与主进程 modelCompactionThresholdCore 条目同构） */
export type AgentCompactionModelThresholdEntry = {
	/** 模型匹配键：模型 id 或 provider/id 精确值，或 `*` 结尾前缀（精确优先、最长前缀胜出） */
	match: string;
	/** 基础窗口（tokens）：触发阈值按窗口档位表折算 */
	threshold?: number;
	/** 固定触发阈值（tokens）：直用，与 threshold 并存时优先 */
	fixedTokens?: number;
};

/** 按模型压缩阈值覆盖设置域（与主进程 agent.compactionModelThresholds 同构） */
export type AgentCompactionModelThresholdsSettings = {
	/** 覆盖开关（缺省关闭：未开启或无命中时走内置窗口档位表） */
	enabled?: boolean;
	/** 覆盖条目列表（match 非空且 threshold/fixedTokens 至少一个为正数才生效） */
	entries?: AgentCompactionModelThresholdEntry[];
};

/** 每模型委派档位取值域（与主进程委派档位一致） */
export type AgentModelDelegationTier = 'eager' | 'balanced' | 'restrained' | 'gated';

/** Responses WebSocket 传输设置（与主进程 agent.responsesWebSocket 同构） */
export type AgentResponsesWebSocketSettings = {
	/** 是否启用 WebSocket 传输，缺省关闭 */
	enabled?: boolean;
	/** 空闲超时（毫秒） */
	idleTimeoutMs?: number;
	/** 失败是否回退 HTTP+SSE，缺省开启 */
	fallbackEnabled?: boolean;
	/** 最大重连次数 */
	maxReconnect?: number;
};

/** Anthropic message-threads 设置（与主进程 agent.anthropicMessageThreads 同构） */
export type AgentAnthropicMessageThreadsSettings = {
	/** 是否启用 message-threads，缺省关闭 */
	enabled?: boolean;
	/** 线程失效时是否重建，缺省开启 */
	rebuildOnInvalid?: boolean;
};

/** worker 线程子代理执行设置（与主进程 agent.subagentWorker 同构） */
export type AgentSubagentWorkerSettings = {
	/** 是否启用 worker 线程执行，缺省关闭 */
	enabled?: boolean;
	/** 最大 worker 数（0=按系统资源自动） */
	maxWorkers?: number;
	/** 空闲回收时间（毫秒） */
	idleTimeoutMs?: number;
};

/** prewalk「实现即交接」门控设置（与主进程 agent.prewalkImplementation 同构） */
export type AgentPrewalkImplementationSettings = {
	/** 是否启用实现即交接判定，缺省关闭 */
	enabled?: boolean;
};

/** 账户池上限（0 表示不限） */
export type AgentAccountPoolLimitsSettings = {
	/** 并发上限 */
	maxConcurrent?: number;
	/** 每分钟使用上限 */
	maxPerMinute?: number;
	/** 每会话累计上限 */
	maxPerSession?: number;
};

/** 命名账户池定义（与主进程 agent.accountPools 同构） */
export type AgentAccountPoolDefinitionSettings = {
	/** 池 id */
	id: string;
	/** 展示名 */
	label?: string;
	/** 池内账户 id 列表 */
	accounts: string[];
	/** 上限 */
	limits?: AgentAccountPoolLimitsSettings;
};

/** 账户池设置（与主进程 agent.accountPools 同构） */
export type AgentAccountPoolsSettings = {
	/** 命名池 */
	pools?: Record<string, AgentAccountPoolDefinitionSettings>;
	/** 缺省池 id */
	defaultPoolId?: string;
	/** 子代理名 → 池 id（inherit 表示继承主会话） */
	subagentPools?: Record<string, string>;
};

export type AgentCustomization = {
	/** 从工作区 `.yuna/rules`、`.cursor/rules` 等目录导入规则文本 */
	importThirdPartyConfigs?: boolean;
	rules?: AgentRule[];
	skills?: AgentSkill[];
	/** 仅手动触发技能的 glob 名单：命中 slug/展示名的条目不进模型技能索引，仍可 ./slug 与 skill:// 调用 */
	manualSkills?: string[];
	subagents?: AgentSubagent[];
	commands?: AgentCommand[];
	/**
	 * Bash 执行策略三档（与 `confirmShellCommands` / `skipSafeShellCommandsConfirm` 同步持久化，便于推断旧配置）。
	 * - always：直接执行（deny 规则仍拦截）
	 * - rules：`toolPermissionRules` 命中 allow 则放行；否则低风险白名单可放行；其余弹窗
	 * - ask_every_time：除 deny 外一律弹窗（allow 规则也不跳过确认）
	 */
	shellPermissionMode?: ShellPermissionMode;
	/** Bash 执行前确认，默认 true */
	confirmShellCommands?: boolean;
	/** 写入文件前确认，默认 false */
	confirmWritesBeforeExecute?: boolean;
	/** 允许编辑参考项目（多根工作区），默认 true；参考项目与主项目对等（增删改查），仅显式关闭才只读（同时约束手动编辑与智能体） */
	referencesEditable?: boolean;
	/** 低风险 shell 命令跳过确认，默认 true */
	skipSafeShellCommandsConfirm?: boolean;
	/** 连续工具失败多少次后暂停询问（默认 5） */
	maxConsecutiveMistakes?: number;
	/** 是否启用连续失败暂停，默认 true */
	mistakeLimitEnabled?: boolean;
	/** 省略 subagent_type 时 Agent 后台运行，默认 false */
	backgroundForkAgent?: boolean;
	/** pty 通道能力（关闭时 run_command 不暴露 pty 参数），默认 true */
	ptyChannelEnabled?: boolean;
	/** 后台化命令能力（关闭时 run_command 不暴露 async 参数），默认 true */
	backgroundCommandEnabled?: boolean;
	/** 常驻服务能力（关闭时 run_command 不暴露 name / ready / mode 参数），默认 false */
	serviceChannelEnabled?: boolean;
	/** 常驻服务注册表条目数量上限，默认 16 */
	serviceRegistryLimit?: number;
	/** xd:// 工具设备传输开关（discoverable 工具经 read/write 承载），默认 true；关闭退回顶层内联 */
	xdevTools?: boolean;
	/** xd:// 挂载设备文档模式，默认 catalog（单行目录）；inline 内联全文，builtins 仅内建内联 */
	xdevDocs?: 'inline' | 'builtins' | 'catalog';
	/** builtins 模式下按 glob 匹配内联的动态设备名单（默认空） */
	xdevInlineDevices?: string[];
	/** 无新 chunk 最长等待（ms），见主进程 agentSettingsTypes */
	streamIdleTimeoutMs?: number;
	/** 是否启用静默 watchdog，默认 true */
	streamIdleWatchdogEnabled?: boolean;
	/**
	 * 提示词缓存预热模式（未设置默认 idle）：
	 * - off：关闭预热
	 * - streaming：仅活跃轮期保护长工具执行中的前缀条目（轮结束即停）
	 * - idle：轮结束后继续空闲期续热（缺省）
	 */
	cacheWarmingMode?: 'off' | 'streaming' | 'idle';
	/**
	 * 提示词缓存 TTL 档位（未设置默认 short）：
	 * - short：5 分钟（默认，所有端点可用）
	 * - long：1 小时（需端点支持 extended-cache-ttl，不支持时自动回退 short）
	 */
	promptCacheTtl?: 'short' | 'long';
	/** 单轮硬超时（ms） */
	roundHardTimeoutMs?: number;
	/** 工具审批空闲超时（ms，0/未设置=关闭；命令执行等高风险工具不参与自动拒绝） */
	toolApprovalIdleTimeoutMs?: number;
	/** ask 表单超时（秒，0/未设置=关闭；非计划模式超时按预选值提交） */
	askTimeoutSeconds?: number;
	/** 是否发送 ask 表单系统通知（未设置默认开启） */
	askNotifyEnabled?: boolean;
	/** 是否朗读 ask 问题（未设置默认关闭） */
	askReadAloud?: boolean;
	/** Agent 最大工具轮次；未设置默认 50，0 表示不限制 */
	maxToolRounds?: number;
	/**
	 * 通用自动续跑（模型提前收尾时自动续跑推进未完成工作）。
	 * - enabled：是否开启，未设置默认开启
	 * - maxRounds：每用户轮最多自动续跑次数，未设置默认 3
	 */
	autoContinuation?: { enabled?: boolean; maxRounds?: number };
	/**
	 * 意外停检测模式：mechanical 用确定性承诺检测恢复（缺省），smart 用 judge 分类文本停
	 * （无 judge 时回落确定性检测），none 关闭。
	 */
	unexpectedStopDetection?: 'none' | 'mechanical' | 'smart';
	/**
	 * 子代理完成度探测（周期侧轮自评 0–100%）。
	 * 未设置默认开启；显式 false 关闭。
	 */
	subagentCompletionProbe?: boolean;
	/** 子代理按调用模型（开启后 TaskCreate 才声明 model 字段；默认关闭） */
	subagentPerCallModel?: boolean;
	/** 子代理排除 AGENTS.md（默认排除，保留 RULES/alwaysApply；显式 false 恢复继承） */
	subagentExcludeAgentsMd?: boolean;
	/** workpool 并发上限（keep-alive 子代理池 worker 数；未设置默认 4） */
	workpoolMaxConcurrency?: number;
	/** provider 并发上限（同一 provider 在途请求数；0=不限，未设置=不限，环境变量优先） */
	providerMaxConcurrency?: number;
	/** 工作区钩子开关（`.yuna/hooks.json`，默认关闭；首次执行需会话内审批） */
	hooksEnabled?: boolean;
	/** 隐藏密钥（默认关闭；开启后出站请求以稳定占位替换密钥，入站还原本实例占位） */
	hideSecrets?: boolean;
	/** 重启后后台子代理复活策略（discard=丢弃并回执；resume=按转录冷恢复） */
	backgroundTaskRevive?: 'resume' | 'discard';
	/** 模型回退：主模型不可用（限流/容量/服务端/用量上限）时自动切换到的模型条目 id；空=关闭 */
	retryFallbackModel?: string;
	/** 模型回退触发策略（any=任意可切换错误；usage-limit=仅用量上限；except-usage-limit=除用量上限外） */
	retryFallbackOn?: RetryFallbackOn;
	/** 成本闸两档预算（按全局币种；0=不限；主进程每轮读取，设置改动即时生效） */
	costGate?: AgentCostGateSettings;
	/** blob 附件外置（内容寻址落盘；缺省关闭行为与既有链路一致） */
	blob?: AgentBlobSettings;
	/** 图像外链托管（缺省关闭；开启后出站图片优先改写为远端引用） */
	blobBroker?: AgentBlobBrokerSettings;
	/** 稳定知识块冻结注入（缺省关闭；关闭时播种/冻结/巩固桥接全链路空操作） */
	stableKnowledge?: boolean;
	/** 受限目录列表（命中即无论审批档位强制审批；空数组零行为变化） */
	restrictedFolders?: string[];
	/** 按模型压缩阈值覆盖（match 支持 id / provider/id 精确与 * 前缀；缺省关闭走内置窗口档位表） */
	compactionModelThresholds?: AgentCompactionModelThresholdsSettings;
	/** 每模型提示模板（模型子串 → 提示词目录 key；缺省空映射不覆盖默认提示） */
	modelPromptTemplates?: Record<string, string>;
	/** 每模型委派档位（模型子串 → 档位；缺省空映射沿用全局档位） */
	modelDelegationTiers?: Record<string, AgentModelDelegationTier>;
	/**
	 * 压缩展示开关（AC5：缺省开；分隔线关闭时消息流不渲染分隔线条目，
	 * 节省关闭时分隔线徽标不含节省 token 数）
	 */
	compactionDisplay?: { showDivider?: boolean; showSavings?: boolean };
	toolPermissionRules?: AgentToolPermissionRule[];
	shouldAvoidPermissionPrompts?: boolean;
	/** 自动审批开关（实验，缺省关闭）：规则内放行档下由审查模型批量裁决每次回复的工具调用 */
	autoReviewEnabled?: boolean;
	memoryExtraction?: AgentMemoryExtractionSettings;
	/** 停轮自动学习（缺省关闭；开启后捕获经验写入记忆并生成受管技能） */
	autolearn?: AgentAutolearnSettings;
	/** 磁盘扫描 skill（工作区 + 全局）的启用/禁用覆盖（key 为 slug） */
	diskSkillEnabledOverrides?: Record<string, boolean>;
	/** 只读继承自宿主平台的 skills 的 IDE 级启用/禁用覆盖（key 为 slug；未设置时跟随平台全局状态） */
	inheritedSkillOverrides?: Record<string, boolean>;
	/** 能力源整源启停覆盖（key=user/workspace/plugin/legacy；false=禁用，缺省启用） */
	capabilitySourceOverrides?: Record<string, boolean>;
	/** 技能 provider 细粒度启停覆盖（key=workspace/user/claude/cursor/opencode/plugin/builtin；缺省启用） */
	skillProviderOverrides?: Record<string, boolean>;
	/** Responses WebSocket 传输（缺省关闭；关闭时保持 HTTP+SSE 链路） */
	responsesWebSocket?: AgentResponsesWebSocketSettings;
	/** Anthropic message-threads（缺省关闭；关闭时请求体零改变） */
	anthropicMessageThreads?: AgentAnthropicMessageThreadsSettings;
	/** worker 线程子代理执行（缺省关闭；关闭时保持进程内原路径） */
	subagentWorker?: AgentSubagentWorkerSettings;
	/** prewalk「实现即交接」门控（缺省关闭） */
	prewalkImplementation?: AgentPrewalkImplementationSettings;
	/** 子代理账户池（缺省空池；未配置时零行为变化） */
	accountPools?: AgentAccountPoolsSettings;
};

export const defaultAgentCustomization = (): AgentCustomization => ({
	importThirdPartyConfigs: true,
	rules: [],
	skills: [],
	subagents: [],
	commands: [],
	referencesEditable: true,
	// info 未显式设置时默认「总是执行」：高频开发命令不再频繁弹审批卡（与主进程/渲染层推断一致）
	shellPermissionMode: 'always',
	confirmShellCommands: false,
	skipSafeShellCommandsConfirm: true,
	maxConsecutiveMistakes: 5,
	mistakeLimitEnabled: true,
	backgroundForkAgent: false,
	// info 命令执行通道能力默认开启，用户可在「智能体行为」关闭
	ptyChannelEnabled: true,
	backgroundCommandEnabled: true,
	// info 常驻服务能力默认关闭：开启后 run_command 可按名注册持久服务
	serviceChannelEnabled: false,
	serviceRegistryLimit: 16,
	// info xd:// 传输默认开启，文档默认单行目录模式
	xdevTools: true,
	xdevDocs: 'catalog',
	xdevInlineDevices: [],
	toolPermissionRules: [],
	shouldAvoidPermissionPrompts: false,
	// info 通用续跑默认开启（3 轮），用户可在「智能体行为」关闭
	autoContinuation: { enabled: true, maxRounds: 3 },
	// info 意外停检测缺省 mechanical：确定性信号续跑，不依赖裁判模型
	unexpectedStopDetection: 'mechanical',
	// info 子代理完成度探测默认开启，用户可在「智能体行为」关闭
	subagentCompletionProbe: true,
	// info 子代理按调用模型默认关闭（开启后 TaskCreate 才对外声明 model 字段）
	subagentPerCallModel: false,
	// info 子代理默认排除 AGENTS.md（保留 RULES/alwaysApply）
	subagentExcludeAgentsMd: true,
	// info workpool 并发上限默认 4
	workpoolMaxConcurrency: 4,
	// info provider 并发上限默认 4（0=不限；环境变量优先）
	providerMaxConcurrency: 4,
	// info 工作区钩子默认关闭（开启后首次执行需会话内审批）
	hooksEnabled: false,
	// info 隐藏密钥默认关闭（开启后出站请求以占位替换密钥）
	hideSecrets: false,
	// info 重启后台任务默认丢弃（不隐式调用模型）；可在「智能体行为」改为 resume
	backgroundTaskRevive: 'discard',
	// info 压缩展示默认全开（分隔线 + 节省徽标），用户可在「智能体行为」关闭
	compactionDisplay: { showDivider: true, showSavings: true },
	// info 工具审批空闲超时默认关闭，不改变既有审批阻塞语义
	toolApprovalIdleTimeoutMs: 0,
	// info ask 默认不超时、发送通知、不朗读问题（与既有交互语义一致）
	askTimeoutSeconds: 0,
	askNotifyEnabled: true,
	askReadAloud: false,
	// info 每模型提示配置默认空映射：缺省零覆盖，默认提示与全局档位不变
	modelPromptTemplates: {},
	modelDelegationTiers: {},
	// info 图像外链托管默认关闭；匿名图床默认不进入优先级，需显式加入才启用
	blobBroker: {
		enabled: false,
		priority: ['provider-files', 'self-hosted'],
		providerFiles: { openai: true, anthropic: true },
		selfHosted: { endpoint: '', token: '', fieldName: 'file' },
		cacheCapacityBytes: 268435456,
		ttlHours: 168,
	},
	// info 传输与子代理执行域默认关闭，关闭时行为与既有链路完全一致
	responsesWebSocket: { enabled: false, idleTimeoutMs: 30000, fallbackEnabled: true, maxReconnect: 2 },
	anthropicMessageThreads: { enabled: false, rebuildOnInvalid: true },
	// info maxWorkers=0 表示按系统资源自动（不强制写固定并发）
	subagentWorker: { enabled: false, maxWorkers: 0, idleTimeoutMs: 60000 },
	prewalkImplementation: { enabled: false },
	// info 账户池默认空表：未配置时保持主会话账户轮转不变
	accountPools: { pools: {}, subagentPools: {} },
});

/** 主进程从 `.claude` / `.cursor` / `.yuna` 的 skills 目录扫描出的项，id 形如 `ws-skill-*`；不应写入 settings 或 `.yuna/agent.json`。 */
export function isWorkspaceDiskImportedSkill(s: { id: string }): boolean {
	return s.id.startsWith('ws-skill-');
}

/** 从用户主目录 `~/.claude/skills/`、`~/.yuna/skills/` 扫描出的全局 skill，id 形如 `global-skill-*`；不应写入 settings 或 `.yuna/agent.json`。 */
export function isGlobalDiskImportedSkill(s: { id: string }): boolean {
	return s.id.startsWith('global-skill-');
}

/** 任何从磁盘扫描导入的 skill（工作区或全局） */
export function isAnyDiskImportedSkill(s: { id: string }): boolean {
	return isWorkspaceDiskImportedSkill(s) || isGlobalDiskImportedSkill(s);
}

export function isPluginImportedSkill(s: { id: string } | null | undefined): boolean {
	return String(s?.id ?? '').startsWith('plugin-skill:');
}

/** 从宿主平台继承的 skill，id 形如 `inherited-skill:<slug>`；只读引用，不应写入 settings 或 `.yuna/agent.json`。 */
export function isPlatformInheritedSkill(s: { id: string } | null | undefined): boolean {
	return String(s?.id ?? '').startsWith('inherited-skill:');
}

export function isPluginImportedSubagent(s: { id: string } | null | undefined): boolean {
	return String(s?.id ?? '').startsWith('plugin-subagent:');
}

export function isPluginImportedCommand(c: { id: string } | null | undefined): boolean {
	return String(c?.id ?? '').startsWith('plugin-command:');
}

/** 与主进程 `agentMessagePrep` 一致：按 slug 合并，后出现的覆盖先前的。 */
export function mergeSkillsBySlug(settingsSkills: AgentSkill[], workspaceSkills: AgentSkill[]): AgentSkill[] {
	const map = new Map<string, AgentSkill>();
	for (const s of settingsSkills) {
		if (s.slug?.trim()) {
			map.set(s.slug.trim().toLowerCase(), s);
		}
	}
	for (const w of workspaceSkills) {
		map.set(w.slug.trim().toLowerCase(), w);
	}
	return [...map.values()];
}
