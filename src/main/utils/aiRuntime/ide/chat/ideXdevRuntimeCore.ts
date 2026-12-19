/**
 * xd:// 装配运行时：把挂载计划编译为 xd handler 可派发的设备状态，
 * 并注入协议路由（handler 注册 + 进程级技能/规则/历史/子代理/任务提供方接线）。
 *
 * 每轮 buildIdeToolSet 调用一次；xdev 关闭时返回 null（灰度回退）。
 */
import * as path from 'node:path';
import * as fs from 'node:fs/promises';

import { aiLogger } from '../../../logger';
import { extractJsonSchemaContent, resolveToolInputSchema } from '../../../ai/tools/_shared/schemaResolver';

import { IdeUrlRouter } from './ideUrlRouterCore';
import { IdeXdevProtocolHandler } from './ideXdevProtocol';
import { IdeHelpUrlHandler } from './ideHelpUrlCore';
import { IdeSkillUrlHandler, getProcessSkills, setProcessSkills, setSkillMcpReader } from './ideSkillUrlCore';
import { IdeRuleUrlHandler, getProcessRules, setProcessRules } from './ideRuleUrlCore';
import { IdeMemoryUrlHandler } from './ideMemoryUrlCore';
import { IdeAgentUrlHandler, setSubAgentRecordProvider as applySubAgentProvider } from './ideAgentUrlCore';
import { IdeHistoryUrlHandler, setHistoryRecordProvider as applyHistoryProvider } from './ideHistoryUrlCore';
import { IdeLocalUrlHandler } from './ideLocalUrlCore';
import { IdeProcUrlHandler, setAsyncJobControlProvider as applyJobProvider } from './ideProcUrlCore';
import { IdeMcpUrlHandler, buildMcpResourceReader, setMcpResourceProvider } from './ideMcpUrlCore';
import { IdeAttachmentUrlHandler } from './ideAttachmentUrlCore';
import { IdeArtifactUrlHandler } from './ideArtifactUrlCore';
import { IdeBuiltinDocsUrlHandler } from './ideBuiltinDocsUrlCore';
import { IdeSshUrlHandler } from './ideSshUrlCore';
import { IdeCfgUrlHandler } from './ideCfgUrlCore';
import { IdeConflictUrlHandler } from './ideConflictUrlCore';
import { IdeGitUrlHandler } from './ideGitUrlCore';
import { IdeSecurityUrlHandler } from './ideSecurityUrlCore';
import { IdeIssueUrlHandler, IdePrUrlHandler } from './ideIssuePrUrlCore';
import { IdeMrUrlHandler } from './ideMrUrlCore';
import { IdeVaultUrlHandler } from './ideVaultUrlCore';
import { IdeOutUrlHandler, setOutRepliesActive } from './ideOutUrlCore';
import { registerCoreSettings } from '../settings/defaultSettingsCatalogCore';
import { createIdeMcpResourceProvider } from './ideMcpProviderCore';
import {
	createSubAgentRecordProvider,
	createAsyncJobControlProvider,
	createHistoryRecordProvider,
	createServiceControl,
	type IdeHistorySnapshotAccessor,
} from './ideXdevProvidersCore';
import type { SubAgentRegistry } from './subAgentCore';
import { resolveThreadArtifactsDir } from '../registry/sessionAnchorCore';
import type { IdeAsyncJobManagerCore } from './asyncJobManagerCore';
import { readIdeXdevSettings } from './ideXdevSettingsCore';
import { IDE_READONLY_MODE_STRIP_TOOLS } from './chatModeCore';
import type { ToolLoadMode } from './ideToolLoadModeCore';
import {
	computeXdevMountPlan,
	toXdevToolInstance,
	type IdeXdevMountedEntry,
} from './ideXdevMountPlanCore';
import {
	planXdevPromptDocs,
	renderXdevPromptDocs,
	xdevDocsFor,
	xdevPromptListing,
	type XdevState,
	type XdevToolInstance,
} from './ideXdevCore';
import {
	computeNetAnnouncement,
	mergeMountDeltas,
	renderMountNotice,
	seedAnnouncedFromHistory,
	type XdevMountDelta,
} from './ideXdevMountNoticeCore';
import { buildSchemeHost, renderSchemeDocsSection } from './ideUrlPromptDocs';
import { renderToolCommandCatalog } from './ideToolCommandShellCore';
import { setLspSettingsChangeListener } from '../settings/sessionOverridesCore';
import { resolveYunaLspSettings } from '../settings/lspSettings';
import { writeKernelLspConfigFile } from './kernelLspConfigBridge';
import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import type { SchemeHostFacts } from './ideUrlPromptDocs';
import type { ResolveContext } from './ideUrlRouterTypes';
import type { UrlRuleMeta, UrlSkillMeta, UrlToolTier } from './ideUrlRouterTypes';
import type { IdeToolEntryLike } from './ideXdevMountPlanCore';

/** 装配输入（ideChatService 传出的轮次上下文最小面） */
export interface IdeXdevRuntimeInput {
	/** 工作区根 */
	workspaceRoot?: string;
	/** 线程 id */
	threadId?: string;
	/** 子代理注册表（agent:// 数据源；缺省时该 scheme 报未接线） */
	subAgentRegistry?: SubAgentRegistry;
	/** 异步任务管理器（proc:// 数据源；缺省时该 scheme 报未接线） */
	jobManager?: IdeAsyncJobManagerCore;
	/** 会话快照访问器（history:// 数据源；缺省时该 scheme 报未接线） */
	historyAccessor?: IdeHistorySnapshotAccessor;
	/** 会话交互事实（promptDoc/settingsApproval 门禁数据源；装配侧按轮次真实计算） */
	sessionFacts?: SchemeHostFacts;
	/** 显式声明档位覆盖（工具名 → loadMode；缺省按名单兜底） */
	declaredModes?: Record<string, ToolLoadMode>;
}

/** 装配运行时（轮次持有；经 interaction/session 穿透到 URL 分流） */
export interface IdeXdevRuntime {
	/** 挂载计划（顶层工具替换 + 设备清单 + removed 名单） */
	plan: ReturnType<typeof computeXdevMountPlan>;
	/** 设备状态（xd handler 派发消费；session.xdevState 注入源） */
	state: XdevState;
	/** 挂载设置快照 */
	settings: ReturnType<typeof readIdeXdevSettings>;
	/** 会话交互事实（docs 段 buildSchemeHost 门禁数据源） */
	sessionFacts: SchemeHostFacts;
}

/** 协议路由注册守卫（进程级一次；重复注册幂等） */
let routerRegistered = false;

/** 会话激活工具名解析器（激活并集的实时来源；缺省只按挂载计划顶层集合） */
let activeToolNameResolver: ((threadId?: string) => Iterable<string> | undefined) | undefined;

/**
 * 注入会话激活工具名解析（激活并集的实时来源）。
 * 装配期不编译本不存在的实例；装配后会话工具集回填的名字经此实时判定激活
 * ——调用方把实例补进 `runtime.state.tools` 即可经 write xd://<name> 派发。
 * @param fn 解析函数；undefined 恢复「仅挂载计划顶层集合」的默认行为
 */
export function setActiveToolNameResolver(
	fn: ((threadId?: string) => Iterable<string> | undefined) | undefined,
): void {
	activeToolNameResolver = fn;
}

/**
 * 注入缝实时激活判定（异常 fail-closed 视为未激活，派发侧诚实报 not found）。
 * @param name 待判定工具名
 * @param threadId 线程 id（透传给解析器）
 * @returns 注入的会话工具集包含该名时 true
 */
function isInjectedActive(name: string, threadId?: string): boolean {
	if (!activeToolNameResolver) return false;
	try {
		const names = activeToolNameResolver(threadId);
		if (!names) return false;
		if (names instanceof Set) return names.has(name);
		for (const candidate of names) {
			if (candidate === name) return true;
		}
		return false;
	} catch {
		return false;
	}
}

/**
 * 注册全量 scheme 协议 handler（进程级幂等）+ 接线 MCP 资源提供方。
 * 注册顺序 = system 段文档面呈现顺序。
 * 导出供补全 RPC 在首个对话轮前保证路由已就绪（否则 scheme 列表为空）。
 */
export function ensureRouterRegistered(): void {
	if (routerRegistered) return;
	// info 设置注册表装配（cfg:// 读树/读键数据源；幂等，应用启动首次装配时注入核心设置项）
	registerCoreSettings();
	// info 内核 LSP 设置变更监听：servers 落内核原生配置文件 + 触发 worker 内核配置重载（尽力而为不阻断写入）
	setLspSettingsChangeListener(() => {
		const settings = resolveYunaLspSettings();
		if (Object.keys(settings.servers).length > 0) {
			void writeKernelLspConfigFile(settings.servers).catch(() => undefined);
		}
		void getIdeToolWorkerClient()
			.lspManage('reload')
			.catch(() => undefined);
	});
	const router = IdeUrlRouter.instance();
	// info 全量 scheme：skill/rule/memory/agent/history/local/proc/mcp/attachment/xd 等
	router.register(new IdeSkillUrlHandler());
	router.register(new IdeRuleUrlHandler());
	router.register(new IdeMemoryUrlHandler());
	router.register(new IdeAgentUrlHandler());
	router.register(new IdeHistoryUrlHandler());
	router.register(new IdeLocalUrlHandler());
	router.register(new IdeProcUrlHandler());
	router.register(new IdeMcpUrlHandler());
	router.register(new IdeAttachmentUrlHandler());
	router.register(new IdeArtifactUrlHandler());
	// info 内置文档（原 omp:// 的 yuna 对等实现，scheme 更名 ide://）
	router.register(new IdeBuiltinDocsUrlHandler());
	// info 远程 SSH 主机（复用终端 Profile 体系与 SFTP 连接能力）
	router.register(new IdeSshUrlHandler());
	// info 设置视图（cfg:// 读树/读键 + 写审批）
	router.register(new IdeCfgUrlHandler());
	// info 冲突块（conflict:// 读整块/单侧 + splice 写解析）
	router.register(new IdeConflictUrlHandler());
	// info 只读 Git 资源（status/log/diff/show；大 patch 溢出 local://）
	router.register(new IdeGitUrlHandler());
	router.register(new IdeXdevProtocolHandler());
	// info 工具文档协议（help://<tool>/<topic> 只读；系统提示与工具描述的按需文档入口）
	router.register(new IdeHelpUrlHandler());
	// info 安全扫描结果树（只读；agent.securityEnabled 门禁）
	router.register(new IdeSecurityUrlHandler());
	// info GitHub issue 只读（gh CLI 实时渲染；PATH 门禁）
	router.register(new IdeIssueUrlHandler());
	// info GitHub PR 只读 + diff 家族（gh CLI 实时渲染；PATH 门禁）
	router.register(new IdePrUrlHandler());
	// info GitLab MR diff 家族（glab CLI 实时渲染；PATH 门禁）
	router.register(new IdeMrUrlHandler());
	// info Obsidian 库读写（CLI 门禁 + agent.vaultTools 设置门禁）
	router.register(new IdeVaultUrlHandler());
	// info 回合中用户回复通道（write-only；会话可达性门禁）
	router.register(new IdeOutUrlHandler());
	// info MCP 资源提供方接线（mcp:// handler 与 skill:// 未知名兜底的共同数据源）
	const mcpProvider = createIdeMcpResourceProvider();
	setMcpResourceProvider(mcpProvider);
	setSkillMcpReader(buildMcpResourceReader());
	routerRegistered = true;
}

/**
 * 从工具条目提取线 wire JSON Schema。
 * inputSchema 可能是 Zod schema / AI SDK Schema 包装 / 纯 JSON Schema，统一经 schemaResolver
 * 归一后再解包出裸 JSON Schema；不归一会导致 Zod 定义的内建设备文档退化为 `{}`。
 * @param entry 工具条目
 * @returns JSON Schema；不可提取时 undefined（设备 docs 退化为无 schema 形态）
 */
function extractJsonSchema(entry: IdeToolEntryLike): unknown {
	const candidate = entry as { inputSchema?: unknown; parameters?: unknown };
	const raw = candidate.inputSchema ?? candidate.parameters;
	if (raw === undefined || raw === null) {
		return undefined;
	}
	try {
		const resolved = extractJsonSchemaContent(resolveToolInputSchema(raw));
		return resolved ?? raw;
	} catch {
		// info 归一失败时保留原值，docs 渲染按既有退化路径处理
		return raw;
	}
}

/** 合法档位集合（非法自声明 fail-closed 到 exec） */
const VALID_TIERS: ReadonlySet<string> = new Set(['read', 'write', 'exec']);

/**
 * 命令/终端/浏览器操控族设备名：设备派发按 exec 档（任意命令与脚本执行能力）。
 * 这些工具在 agent/team 全量模式常驻顶层，同时并入 xd:// 派发并集，
 * 缺省档位必须保守取 exec，不能因未自声明而回落 read。
 */
const DEVICE_EXEC_TOOL_NAMES: ReadonlySet<string> = new Set([
	'bash',
	'run_command',
	'terminal',
	'browser',
	'browser_control',
	'browserCapture',
	'playwright',
]);

/**
 * 只读模式剥离的工具名单即副作用面真源：只读会话（plan/ask/debug 与只读子代理）
 * 剥离它们是为阻断工作区/系统变更，经 xd:// 设备派发不得因缺省档位回落 read 而重新可达。
 */
const DEVICE_SIDE_EFFECT_TOOL_NAMES: ReadonlySet<string> = new Set(IDE_READONLY_MODE_STRIP_TOOLS);

/**
 * 解析挂载设备的写审批档位函数（协议规范语义：由被包裹工具自身的
 * approval(args) 得档位，缺省按族兜底）。解析顺序：
 * 1. 工具自声明 approvalTier(args) —— 真实档位来源（同步决策）
 * 2. needsApproval 布尔：false → read（免审只读）、true → write（需审批写类）
 * 3. needsApproval 函数：无法同步求值，保守取 write（需审批，不升 exec）
 * 4. 副作用内建兜底：命令/终端/浏览器操控族 → exec；只读模式剥离名单 → write
 *    （未自声明时绝不回落 read，防只读会话经设备面静默执行副作用）
 * 5. 其余缺省按族：mcp__ 前缀 → write（防只读误判）；内建 → read
 * 任何非法返回值 fail-closed 到 exec（绝不静默放行）。
 * @param name 设备名
 * @param entry 工具条目
 * @returns 档位函数（入参为写 payload 解析后的 args）
 */
export function resolveDeviceApprovalTier(
	name: string,
	entry: unknown,
): (args: Record<string, unknown>) => UrlToolTier {
	const shaped = entry as { approvalTier?: unknown; needsApproval?: unknown } | null;
	const declared = shaped?.approvalTier;
	if (typeof declared === 'function') {
		return (args: Record<string, unknown>): UrlToolTier => {
			try {
				const tier = (declared as (input: Record<string, unknown>) => unknown)(args);
				return typeof tier === 'string' && VALID_TIERS.has(tier) ? (tier as UrlToolTier) : 'exec';
			} catch {
				return 'exec';
			}
		};
	}
	const gate = shaped?.needsApproval;
	if (typeof gate === 'boolean') {
		const tier: UrlToolTier = gate ? 'write' : 'read';
		return () => tier;
	}
	if (typeof gate === 'function') {
		return () => 'write';
	}
	// info 副作用内建（只读模式剥离名单）缺省档位：命令族 exec、写类 write，
	// info 防止未自声明档位的顶层工具经 xd:// 派发在只读会话静默执行
	if (DEVICE_EXEC_TOOL_NAMES.has(name)) return () => 'exec';
	if (DEVICE_SIDE_EFFECT_TOOL_NAMES.has(name)) return () => 'write';
	if (name.startsWith('mcp__')) return () => 'write';
	return () => 'read';
}

/**
 * 构建轮次 xd 装配运行时。
 * xdev 关闭返回 null（调用方保持原工具集）；开启时：
 * 1. 计算挂载计划（discoverable 全移出为设备）
 * 2. 设备编译为 XdevToolInstance（schema/审批档位提取）；
 *    顶层激活工具全量并入派发并集（mounted ∪ active）
 * 3. 注册协议 handler + 注入进程级提供方
 * @param tools 完整工具集（IDE 五件套 + web/kb/memory/goal + MCP 注入后）
 * @param input 轮次上下文（workspaceRoot/threadId/sessionFacts/declaredModes）
 * @returns 运行时；xdev 关闭 null
 */
export function buildIdeXdevRuntime(
	tools: Record<string, unknown>,
	input: IdeXdevRuntimeInput,
): IdeXdevRuntime | null {
	// info out:// 回复通道可达性按轮次刷新（xdev 关闭路径同样更新，防状态残留）
	setOutRepliesActive(input.sessionFacts?.hasInteractiveUi === true);
	const settings = readIdeXdevSettings();
	if (!settings.enabled) return null;
	ensureRouterRegistered();

	// info 会话资源提供方注入（agent/proc/history 数据源；按线程绑定，每轮装配覆盖）
	if (input.subAgentRegistry && input.threadId) {
		applySubAgentProvider(createSubAgentRecordProvider(input.subAgentRegistry, input.threadId));
	}
	if (input.jobManager) {
		// info proc:// 数据源：任务管理器 + 子代理注册表（job 外 agent 枚举/终止）+
		// info 常驻服务控制面（stdin/mode/stop 真实守护进程通道；能力开关在控制面内部逐调用校验）
		const serviceControl = createServiceControl(input.workspaceRoot);
		applyJobProvider(
			createAsyncJobControlProvider(input.jobManager, {
				...(input.subAgentRegistry ? { subAgentRegistry: input.subAgentRegistry } : {}),
				...(serviceControl ? { serviceControl } : {}),
			}),
		);
	}
	if (input.historyAccessor) {
		applyHistoryProvider(createHistoryRecordProvider(input.historyAccessor));
	}

	// info 挂载计划：内置名单 = 非 mcp__ 前缀（IDE 内建工具摘要不做第三方截断）
	const builtInNames = new Set(Object.keys(tools).filter((name) => !name.startsWith('mcp__')));
	const plan = computeXdevMountPlan({
		tools,
		xdevEnabled: true,
		builtInNames,
		// info 透传工具显式声明档位（否则 per-tool loadMode 被名单兜底覆盖）
		...(input.declaredModes ? { declaredModes: input.declaredModes } : {}),
	});

	// info 设备编译：schema 提取 + 审批档位按工具自声明/族兜底解析（见 resolveDeviceApprovalTier）
	const deviceTools = new Map<string, XdevToolInstance>();
	for (const entry of plan.mounted) {
		deviceTools.set(
			entry.name,
			toXdevToolInstance(entry, extractJsonSchema(entry.tool), resolveDeviceApprovalTier(entry.name, entry.tool)),
		);
	}
	// info 顶层激活并集派发：keep-top-level ∪ 当前会话全部激活工具。
	// info 会话顶层工具全量编译为设备实例，使 write xd://<tool> 可派发（mounted ∪ active 语义）；
	// info 装配后回填的会话工具经 setActiveToolNameResolver 实时并入（见 isInjectedActive）。
	const activeNames = new Set<string>(Object.keys(plan.topTools));
	for (const name of activeNames) {
		const entry = plan.topTools[name];
		if (!entry) continue;
		const entryLike = entry as IdeToolEntryLike;
		deviceTools.set(
			name,
			toXdevToolInstance(
				{ name, tool: entryLike, summary: name, dynamic: !builtInNames.has(name) },
				extractJsonSchema(entryLike),
				// info 顶层工具档位与直调审批同口径（自声明/needsApproval/族兜底），不硬编码 read
				resolveDeviceApprovalTier(name, entryLike),
			),
		);
	}
	const state: XdevState = {
		tools: deviceTools,
		mountedNames: new Set(plan.mounted.map((entry) => entry.name)),
		builtInNames,
		isActive: (name: string) => activeNames.has(name) || isInjectedActive(name, input.threadId),
	};

	// info 挂载变化追踪（notice 数据源；docs 段列出的设备视为 base 目录已认领）
	const docsPlanForClaim = planXdevPromptDocs(state, settings.docsMode, settings.inlineDevices);
	trackXdevMountDelta(input.threadId, state.mountedNames, new Set(docsPlanForClaim.catalog.keys()));

	// info 会话交互事实随运行时持有（docs 段与 URL 分流共用同一真源）
	const sessionFacts: SchemeHostFacts = input.sessionFacts ?? {};
	const runtime: IdeXdevRuntime = { plan, state, settings, sessionFacts };
	// info 进程级最近运行时（补全等非轮次场景兜底数据源）
	lastXdevRuntime = runtime;
	return runtime;
}

/**
 * 装配设备执行权限门（时序收口）。
 * 必须在 state 创建之后、`toSessionXdevState` 快照之前调用——快照按值复制
 * decorateExecution，晚于快照赋值会让权限门只留在 runtime.state、进不了
 * 会话形状（派发面拿不到门，等于没装）。
 * @param runtime 装配运行时（null/undefined 视为无事发生）
 * @param gate 执行装饰器（权限门等）；undefined 不赋值
 * @returns 实际完成赋值时 true
 */
export function applyXdevPermissionGate(
	runtime: IdeXdevRuntime | null | undefined,
	gate: ((tool: XdevToolInstance) => XdevToolInstance) | undefined,
): boolean {
	if (!runtime || !gate) return false;
	runtime.state.decorateExecution = gate;
	return true;
}

/**
 * 把设备状态注入工具会话形状（URL 分流的 read/write 路径消费）。
 * 必须是完整 XdevState（清单渲染依赖 builtInNames；只传三字段会在 xdevEntries
 * 读取 builtInNames.has 时报错）。
 * @param runtime 装配运行时
 * @param threadId 线程 id
 * @returns 会话形状上的 xdevState 字段值
 */
export function toSessionXdevState(
	runtime: IdeXdevRuntime,
	threadId?: string,
): {
	tools: Map<string, XdevToolInstance>;
	mountedNames: Set<string>;
	builtInNames: Set<string>;
	isActive: (name: string) => boolean;
	threadId?: string;
	decorateExecution?: (tool: XdevToolInstance) => XdevToolInstance;
} {
	return {
		tools: runtime.state.tools,
		mountedNames: runtime.state.mountedNames,
		// info 内置名单必需（清单目录渲染的第三方截断判定）
		builtInNames: runtime.state.builtInNames,
		isActive: runtime.state.isActive,
		threadId,
		// info 执行装饰器透传（权限门等；动态派发路径消费）
		...(runtime.state.decorateExecution ? { decorateExecution: runtime.state.decorateExecution } : {}),
	};
}

/** 挂载设备条目再导出（装配侧类型引用便利） */
export type { IdeXdevMountedEntry };

/** 进程级提供方 setter 再导出（装配侧一处 import 完成接线） */
/** 装配侧 provider setter 再导出（源模块直出；本地绑定处用 apply* 别名避免冲突） */
export { setProcessSkills, setSkillMcpReader } from './ideSkillUrlCore';
export { setProcessRules } from './ideRuleUrlCore';
export { setMcpResourceProvider } from './ideMcpUrlCore';
export { setSubAgentRecordProvider } from './ideAgentUrlCore';
export { setAsyncJobControlProvider } from './ideProcUrlCore';
export { setHistoryRecordProvider } from './ideHistoryUrlCore';

/** 轮次运行时注册表（threadId → 最近一次装配的 runtime；docs 段构建与 notice 消费） */
const threadRuntimes = new Map<string, IdeXdevRuntime>();

// info 进程级最近装配运行时（补全 RPC 等非轮次场景的兜底：线程 id 缺失/新会话时仍可列设备）
let lastXdevRuntime: IdeXdevRuntime | undefined;

/** 跨轮挂载 notice 状态（线程级；对冲合并/净公告/重播种的数据源） */
interface ThreadNoticeState {
	/** 上轮挂载集（本轮 delta 基线） */
	lastMounted: Set<string>;
	/** 待投递增量（对冲合并累计） */
	pending: XdevMountDelta | null;
	/** 历史已公告设备名（净公告排除集） */
	announced: Set<string>;
	/** 上轮 base prompt 目录已认领设备名（首轮已见，不重复公告） */
	baseCatalog: Set<string>;
}

/** 线程 → notice 状态 */
const noticeStates = new Map<string, ThreadNoticeState>();

/**
 * 记录本轮挂载集变化（buildIdeXdevRuntime 装配尾调用）。
 * 与上轮挂载集求差集得 delta，对冲合并进 pending；首轮 baseCatalog 认领
 * （docs 段已列出的设备不公告——模型首轮已见）。
 * @param threadId 线程 id
 * @param mountedNames 本轮挂载设备名集合
 * @param catalogNames 本轮 docs 段已列出的设备名（base prompt 认领集）
 */
export function trackXdevMountDelta(
	threadId: string | undefined,
	mountedNames: ReadonlySet<string>,
	catalogNames: ReadonlySet<string>,
): void {
	if (!threadId) return;
	let state = noticeStates.get(threadId);
	if (!state) {
		state = { lastMounted: new Set(), pending: null, announced: new Set(), baseCatalog: new Set() };
		noticeStates.set(threadId, state);
	}
	const added: string[] = [];
	const removed: string[] = [];
	for (const name of mountedNames) {
		if (!state.lastMounted.has(name)) added.push(name);
	}
	for (const name of state.lastMounted) {
		if (!mountedNames.has(name)) removed.push(name);
	}
	// info 对冲合并（挂载→卸载互相取消）
	state.pending = mergeMountDeltas(state.pending, { added, removed });
	state.lastMounted = new Set(mountedNames);
	state.baseCatalog = new Set(catalogNames);
}

/**
 * 消费挂载 notice（轮次装配时调用；返回一次性公告文本，无净变化返回 null）。
 * 净变化相对「历史已公告 ∪ base 目录已认领」计算；docs 预算内携带新挂载设备文档。
 * @param threadId 线程 id
 * @returns notice 文本；无净变化 null
 */
export function consumeXdevMountNotice(threadId: string | undefined): string | null {
	if (!threadId) return null;
	const state = noticeStates.get(threadId);
	if (!state?.pending) return null;
	const net = computeNetAnnouncement(state.pending, state.announced, state.baseCatalog);
	state.pending = null;
	if (!net) return null;
	const runtime = threadRuntimes.get(threadId);
	if (!runtime) return null;
	// info docs 搭车（新挂载设备文档；预算由 xdevCore 常量约束）
	const docs = xdevDocsFor(runtime.state, net.added, runtime.settings.docsMode, runtime.settings.inlineDevices);
	const notice = renderMountNotice(net, () => docs);
	// info 更新已公告集（added 收录 / removed 剔除）
	for (const name of net.added) state.announced.add(name);
	for (const name of net.removed) state.announced.delete(name);
	return notice;
}

/**
 * resume 重播种（仅线程首次装配时生效）：从持久化 notice 历史回放已公告名单，
 * 防重连后重复公告打破 provider 前缀缓存。
 * @param threadId 线程 id
 * @param notices 历史 notice 文本（按时间序）
 */
export function seedXdevAnnouncementsFromHistory(threadId: string | undefined, notices: readonly string[]): void {
	if (!threadId) return;
	const seeded = seedAnnouncedFromHistory(notices);
	// info 装配（track）可能先于 seed 建立状态；此时并入已公告名单而非早退，
	// info 使 seed 与调用顺序无关（防重启后重复公告破坏前缀缓存）。
	const existing = noticeStates.get(threadId);
	if (existing) {
		for (const name of seeded) existing.announced.add(name);
		return;
	}
	noticeStates.set(threadId, {
		lastMounted: new Set(),
		pending: null,
		announced: seeded,
		baseCatalog: new Set(),
	});
}

/**
 * 清理线程 notice 状态（会话结束联动）。
 * @param threadId 线程 id
 */
export function clearThreadNoticeState(threadId: string | undefined): void {
	if (threadId) noticeStates.delete(threadId);
}

/**
 * 登记轮次运行时（buildIdeToolSet 装配尾调用；同线程覆盖旧值）。
 * @param threadId 线程 id
 * @param runtime 装配运行时（null = xdev 关闭，清登记）
 */
export function registerThreadXdevRuntime(threadId: string | undefined, runtime: IdeXdevRuntime | null): void {
	if (!threadId) return;
	if (runtime) {
		threadRuntimes.set(threadId, runtime);
	} else {
		threadRuntimes.delete(threadId);
	}
}

/**
 * 读取轮次运行时（system 段 docs 构建 / 渲染投影查询）。
 * @param threadId 线程 id
 * @returns 运行时；未装配或已清理 undefined
 */
export function getThreadXdevRuntime(threadId: string | undefined): IdeXdevRuntime | undefined {
	return threadId ? threadRuntimes.get(threadId) : undefined;
}

/**
 * 读取进程级最近装配运行时（补全等非轮次场景兜底数据源）。
 * @returns 最近运行时；从未装配 undefined
 */
export function getLastXdevRuntime(): IdeXdevRuntime | undefined {
	return lastXdevRuntime;
}

/**
 * 清理线程运行时（会话结束联动；防注册表随线程数累积）。
 * @param threadId 线程 id
 */
export function clearThreadXdevRuntime(threadId: string | undefined): void {
	if (threadId) threadRuntimes.delete(threadId);
}

/**
 * 会话结束清理缝（波次2 在会话结束处调用）：
 * 一并回收线程 notice 状态与轮次运行时，防注册表随线程数累积。
 * @param threadId 线程 id
 */
export function onThreadEnded(threadId: string | undefined): void {
	clearThreadNoticeState(threadId);
	clearThreadXdevRuntime(threadId);
}

/** 技能条目最小面（磁盘技能 AgentPrepSkill 与插件技能 PluginSkillItem 的并集） */
interface SkillLike {
	/** 目录名（寻址键候选） */
	slug: string;
	/** 展示名 */
	name?: string;
	/** 描述 */
	description?: string;
	/** 技能正文（AgentPrepSkill / PluginSkillItem 携带；无磁盘目录时编译为内联技能） */
	content?: string;
	/** 磁盘技能基目录（AgentPrepSkill） */
	skillDir?: string;
	/** 插件技能基目录（PluginSkillItem） */
	skillBaseDirAbs?: string;
	/** 插件包根（PluginSkillItem；containRoot 来源） */
	pluginRootAbs?: string;
	/** 隐藏技能（不进模型索引；skill:// 仍可寻址） */
	hide?: boolean;
}

/**
 * 把装配侧技能清单编译为 skill:// 元数据并注入进程级注册。
 * 兼容磁盘技能（AgentPrepSkill：skillDir）、插件技能（PluginSkillItem：skillBaseDirAbs/pluginRootAbs）
 * 以及无磁盘目录的运行时内联技能（仅 content：如官方 content-only 技能）。
 * @param skills 装配技能清单
 * @returns skill:// 元数据列表
 */
export function syncProcessSkills(skills: readonly SkillLike[]): UrlSkillMeta[] {
	const metas: UrlSkillMeta[] = [];
	for (const skill of skills) {
		// info 基目录：插件技能优先 skillBaseDirAbs，磁盘技能用 skillDir
		const baseDir = (skill.skillBaseDirAbs ?? skill.skillDir)?.replace(/\\/g, '/');
		const name = skill.name || skill.slug;
		if (!name) continue;
		let meta: UrlSkillMeta;
		if (baseDir) {
			meta = {
				name,
				description: skill.description,
				// info SKILL.md 路径（skill://<name> 定位目标）
				filePath: `${baseDir.replace(/[\\/]+$/, '')}/SKILL.md`,
				baseDir,
				// info 插件技能包裹根（插件包根；解析目标必须落在其中）
				...(skill.pluginRootAbs ? { containRoot: skill.pluginRootAbs.replace(/\\/g, '/') } : {}),
				// info hide 透传：隐藏技能不进模型清单，但仍可经 skill:// 寻址
				...(skill.hide === true ? { hide: true } : {}),
			};
		} else if (typeof skill.content === 'string' && skill.content.trim().length > 0) {
			// info 无磁盘目录但有正文：内联技能（skill://<name> 直接返回正文）
			meta = {
				name,
				description: skill.description,
				inlineContent: skill.content,
				...(skill.hide === true ? { hide: true } : {}),
			};
		} else {
			continue;
		}
		metas.push(meta);
		// info 技能索引以 slug 广播（read skill://<slug>）；展示名与 slug 不同时补 slug 别名，
		// info 防 frontmatter name ≠ 目录 slug 时寻址落空（插件命名空间名保留为主键）
		if (skill.slug && skill.slug !== name) {
			metas.push({ ...meta, name: skill.slug });
		}
	}
	setProcessSkills(metas);
	return metas;
}

/**
 * 把装配侧规则清单编译为 rule:// 元数据并注入进程级注册。
 * @param rules 装配规则清单（name → 正文；来源 = .yuna/rules 磁盘规则 + 设置域规则）
 * @returns rule:// 元数据列表
 */
export function syncProcessRules(rules: ReadonlyArray<{ name: string; content: string; filePath?: string; description?: string }>): UrlRuleMeta[] {
	const metas: UrlRuleMeta[] = rules.map((rule) => ({
		name: rule.name,
		content: rule.content,
		filePath: rule.filePath,
		// info description 透传：rule:// 补全候选展示（frontmatter description）
		...(rule.description ? { description: rule.description } : {}),
	}));
	setProcessRules(metas);
	return metas;
}

/**
 * 合成 device-only write 传输工具（只读子代理用）。
 *
 * 只读子代理（explore profile）顶层无 write：设备不可达（write 是 xd:// 传输
 * 工具）。合成注入仅放行 URL 写（设备派发 + sandbox scratch）的 write 形态，
 * 本地文件写全拒——拒绝文案引导经设备执行或 local:// 落 scratch。
 * 传输恒以只读会话语义调用分流层（readonlyMode=true）：xd:// 仅挂载设备可达、
 * write/exec 档在无审批回调时按失败关闭拒绝。
 * @param session 写分流会话（workspaceRoot/threadId/设备状态）
 * @param urlDispatchEnabled 分流开关
 * @param requestApproval 审批回调（debug 模式注入以放行执行类动作；缺省 fail-closed）
 * @returns aiTool 形态条目（name=write）
 */
export function createDeviceOnlyWriteTransport(
	session: {
		workspaceRoot: string;
		threadId?: string;
		xdevSessionState?: { tools: Map<string, unknown>; mountedNames: Set<string>; builtInNames: Set<string>; isActive: (name: string) => boolean };
	},
	urlDispatchEnabled: boolean,
	requestApproval?: (decision: { tier: UrlToolTier; reason?: string }, policyKey: string, url: string) => Promise<boolean>,
): { name: 'write'; description: string; execute: (input: unknown) => Promise<string> } {
	return {
		name: 'write',
		description:
			'写入目标（只读会话形态）：仅支持 write xd://<tool>（设备执行，content 为 JSON 参数）与 write local://<path>（scratch 落盘）。' +
			'本地文件路径写入被拒绝——最终结果请经汇报工具提交。',
		execute: async (input) => {
			const params = input as { path?: string; content?: string };
			const rawPath = typeof params.path === 'string' ? params.path : '';
			const content = typeof params.content === 'string' ? params.content : '';
			if (!rawPath.startsWith('xd://') && !rawPath.startsWith('local://')) {
				return 'error: 此会话为只读形态：本地文件写入不可用。设备执行请用 write xd://<tool>；中间产物请落 local://<path>。';
			}
			const { executeInternalUrlWrite, parseIdeUrlFileWriteTarget } = await import('./ideUrlDispatch');
			const result = await executeInternalUrlWrite(rawPath, content, {
				enabled: urlDispatchEnabled,
				context: {
					cwd: session.workspaceRoot,
					sessionId: session.threadId,
					localProtocolOptions: session.threadId
						? { sessionId: session.threadId, artifactsDir: resolveThreadArtifactsDir(session.threadId) }
						: undefined,
				},
				writeContext: {
					session: { threadId: session.threadId, xdevState: session.xdevSessionState },
					toolCall: { id: `device-only-${Date.now()}`, context: {} },
				},
				// info 只读会话语义：设备派发收窄到挂载集，写/exec 档按审批回调或失败关闭
				readonlyMode: true,
				...(requestApproval ? { requestApproval } : {}),
			});
			if (result === null) return 'error: 写入目标不可达。';
			// info via=file 写标记：落盘路径由本传输消费（与原生 write 管道一致，防标记串泄漏给模型）
			const fileTarget = parseIdeUrlFileWriteTarget(result);
			if (fileTarget) {
				try {
					// info 落盘目录可能尚未创建（scratch 会话根）：先建父目录再写
					await fs.mkdir(path.dirname(fileTarget), { recursive: true });
					await fs.writeFile(fileTarget, content, 'utf8');
				} catch (error) {
					// info 落盘异常转为模型可读错误（与其余工具错误形态一致）
					const message = error instanceof Error ? error.message : String(error);
					return `error: 写入失败（${fileTarget}）：${message}`;
				}
				return `Successfully wrote ${Buffer.byteLength(content, 'utf-8')} bytes to ${fileTarget}`;
			}
			return result;
		},
	};
}

/**
 * 已告警过的线程（设备传输位缺失留痕去重）：灰度关闭时每轮都会走补位，
 * 按线程只留一条痕迹，防长会话日志刷屏。
 */
const deviceTransportWarnedThreads = new Set<string>();

/**
 * 顶层缺 write 时补 device-only write 传输合成（只读形态收口）。
 *
 * write 是 xd:// 唯一执行传输工具：只读会话模式剥离、智能体工具策略收敛后
 * 顶层无 write 即设备不可达。本函数按线程运行时判定并就地注入合成条目，
 * 已有 write、缺工作区根或本线程未装配运行时时零改动（返回 false）。
 * @param tools 目标工具集（就地注入）
 * @param input 线程身份与工作区根（工作区根缺失时不注入）+ 可选审批回调
 * @returns 实际注入时 true
 */
export function ensureDeviceOnlyWriteTransport(
	tools: Record<string, unknown>,
	input: {
		workspaceRoot?: string;
		threadId: string;
		requestApproval?: (decision: { tier: UrlToolTier; reason?: string }, policyKey: string, url: string) => Promise<boolean>;
	},
): boolean {
	if (tools.write || !input.workspaceRoot) return false;
	const runtime = getThreadXdevRuntime(input.threadId);
	if (!runtime) {
		// info 线程未装配 xdev 运行时：设备面不可达，按线程留一条痕迹便于排查（不阻断本轮）
		if (!deviceTransportWarnedThreads.has(input.threadId)) {
			// info 去重集合上限保护（线程数有限，超限重置避免无界增长）
			if (deviceTransportWarnedThreads.size > 500) deviceTransportWarnedThreads.clear();
			deviceTransportWarnedThreads.add(input.threadId);
			aiLogger.warn(
				`[ide-agent] device-only write 未注入：thread=${input.threadId} 未装配 xdev 运行时`,
			);
		}
		return false;
	}
	const transport = createDeviceOnlyWriteTransport(
		{
			workspaceRoot: path.resolve(input.workspaceRoot),
			threadId: input.threadId,
			xdevSessionState: toSessionXdevState(runtime, input.threadId),
		},
		true,
		input.requestApproval,
	);
	tools[transport.name] = transport;
	return true;
}

/**
 * xd docs 段选项
 */
export interface XdevDocsSectionOptions {
	/** 是否广告 MCP roster（false 时 MCP 不进 system 前缀，仅工具段/发现入口可见） */
	includeMcpRoster?: boolean;
}

/**
 * 构建 system 段 xd docs 段（docs 策略：inline/builtins/catalog + 三级预算）。
 *
 * 组成（按序）：
 * 1. 设备清单（read xd:// 一次呈现挂载目录 + 使用说明——发现主入口）
 * 2. 文档策略产物（catalog 默认：单行目录；inline/builtins：预算内内联完整文档；
 *    MCP 路由清单已列出的设备不重复进目录行）
 * 3. 内部 URL scheme 文档面（skill://memory:// 等 promptDoc 行，门禁过滤）
 * 4. MCP 路由投影（mcp__ → xd:// 映射，64 条/4000 字符上限；可选关闭）
 *
 * 空挂载且有 scheme 文档面时仅产出文档面（skill:// 等 scheme 独立于设备挂载，
 * 只要装配侧有可读技能就应广告）；
 * 空挂载且无文档面返回空串（`rendered.includes('xd://')` 认领语义不变）。
 * @param runtime 轮次装配运行时
 * @param options 段选项（includeMcpRoster=false 时 MCP roster 不进 system 前缀）
 * @returns system 段文本；空挂载且无文档面时空串
 */
export function buildXdevDocsSection(
	runtime: IdeXdevRuntime,
	options?: XdevDocsSectionOptions,
): string {
	const { state, settings } = runtime;
	const includeMcpRoster = options?.includeMcpRoster !== false;
	// info 可见挂载集：排除 MCP 时只保留非 MCP 设备（roster 变化不影响 system 前缀）
	const visibleMountedNames = includeMcpRoster
		? state.mountedNames
		: new Set([...state.mountedNames].filter((name) => !name.startsWith('mcp__')));
	// info promptDoc 文档面：经路由器 describe 汇总（handler.promptDoc；门禁按真实会话事实过滤）。
	// info 会话事实取进程级注册（技能/规则装配侧同步），修「传 undefined 致 skill/rule 恒不广告」缺陷。
	// info 独立于设备挂载先算：空挂载时文档面仍可产段（skill:// 不依赖设备）
	const schemeHost = buildSchemeHost(runtime.sessionFacts, {
		skills: getProcessSkills(),
		rules: getProcessRules(),
	} as ResolveContext);
	const schemeDocs = IdeUrlRouter.instance().describe(schemeHost);
	// info 空挂载：设备清单/目录/MCP 投影不产段；有 scheme 文档面时仅出文档面
	if (visibleMountedNames.size === 0) {
		if (schemeDocs.length === 0) return '';
		return renderSchemeDocsSection(schemeHost, schemeDocs);
	}
	// info 设备清单（发现主入口）
	const listing = xdevPromptListing(state, { includeMcpRoster });
	// info 文档策略：catalog 默认单行目录；inline/builtins 按预算内联（外部描述 200 字节截断）
	const docsPlan = planXdevPromptDocs(state, settings.docsMode, settings.inlineDevices, {
		includeMcpRoster,
	});
	// info MCP 路由清单已成段列出的设备去重：目录行不再重复列同一设备
	const routedCatalogNames = new Set(
		[...visibleMountedNames].filter((name) => name.startsWith('mcp__')),
	);
	// info 设备清单已逐项列出挂载设备：目录条目不再重复；仅保留按策略内联的文档段
	const docsRendered = renderXdevPromptDocs(docsPlan, routedCatalogNames, visibleMountedNames);
	// info 工具命令目录：新会话挂载工具可经 bash 直接调用（与 xd:// 并行广告，兼容迁移期）
	const commandCatalog = renderToolCommandCatalog(state);
	const sections = [
		'## xd:// 工具设备（同轮发现即调用）',
		'',
		listing,
		'',
		docsRendered,
		commandCatalog,
		schemeDocs.length > 0 ? renderSchemeDocsSection(schemeHost, schemeDocs) : '',
	].filter((section) => section !== '');
	return sections.join('\n\n');
}
