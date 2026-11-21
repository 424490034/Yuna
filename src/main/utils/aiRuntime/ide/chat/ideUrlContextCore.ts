/**
 * 轮次上下文编译：把 yuna 会话形状统一编译为路由上下文，
 * 保证所有 handler 看到同一调用者身份（多会话宿主正确性的关键）。
 *
 * read/write 等工具调用 sessionResolveContext/sessionWriteContext 后
 * 传给路由器；handler 优先消费上下文字段而非进程全局状态。
 */
import type {
	LocalProtocolOptions,
	ResolveContext,
	SessionBranchEntry,
	UrlAttachmentMeta,
	UrlSkillMeta,
	UrlToolContext,
	UrlToolSession,
	UrlToolTier,
	UrlRuleMeta,
	WriteContext,
} from './ideUrlRouterTypes';

/**
 * yuna 会话形状（工具构建选项 + 交互上下文的协议路由最小面）。
 * 由 ideNativeTools/ideChatService 装配侧填充。
 */
export interface IdeUrlSessionShape {
	/** 工作区根（cwd 语义） */
	workspaceRoot: string;
	/** 线程 id（稳定会话标识） */
	threadId?: string;
	/** 会话文件路径（历史/子代理寻址防跨根遮蔽；无则缺省） */
	sessionFile?: string;
	/** 轮次中止信号 */
	signal?: AbortSignal;
	/** 已加载技能清单（skill:// 寻址源） */
	skills?: UrlSkillMeta[];
	/** 适用规则清单（rule:// 寻址源） */
	rules?: UrlRuleMeta[];
	/** 会话附件注册列表（attachment:// 寻址源） */
	attachments?: UrlAttachmentMeta[];
	/** local:// scratch 根选项（缺省时由 local handler 按线程派生） */
	localProtocolOptions?: LocalProtocolOptions;
	/** 工具文档主题映射（工具名 → 主题 → 正文；help://<tool>/<topic> 数据源） */
	toolDocTopics?: Record<string, Record<string, string>>;
	/** xd:// 设备状态（装配侧注入；read/write 路径设备派发必需；完整状态含内置名单） */
	xdevSessionState?: {
		tools: Map<string, unknown>;
		mountedNames: Set<string>;
		builtInNames: Set<string>;
		isActive: (name: string) => boolean;
		/** 执行装饰器（权限门等；动态派发路径消费） */
		decorateExecution?: (tool: never) => unknown;
	};
	/** 目录列举跳过标记（搜索类调用方使用） */
	skipDirectoryListing?: boolean;
	/** 调用会话是否具备交互式设置审批能力（cfg:// 写门） */
	settingsApproval?: boolean;
	/** 执行策略「总是允许」（cfg:// 等审批门据此与全局策略一致放行） */
	alwaysAllow?: boolean;
	/** 调用会话的子代理深度（cfg:// 写门） */
	taskDepth?: number;
	/** 当前会话分支 entry 读取器（history://current/full 数据源） */
	getSessionBranch?: (threadId: string) => readonly SessionBranchEntry[] | undefined;
	/** 实验性上下文管理开关（history://current/full 门禁） */
	experimentalContextManagement?: boolean;
	/** 只读聚焦会话的源工件目录（artifact:// agent:// history:// 的受限作用域数据源） */
	seanceSourceArtifactsDir?: string;
}

/**
 * 提取会话的 local:// 根映射（未显式提供时缺省）。
 * @param session 会话形状
 * @returns local 根选项
 */
export function sessionLocalProtocolOptions(session: IdeUrlSessionShape): LocalProtocolOptions | undefined {
	return session.localProtocolOptions;
}

/**
 * 编译读上下文之外的 local:// 根映射解析（层级回退）。
 * 本层不自动回退 local 根映射（AgentRegistry main 兜底在 local handler 侧完成）：
 * 仅消费显式上下文映射，缺失时 undefined（local handler 侧按会话派生短根兜底）。
 * @param context 读上下文
 * @returns local 根选项；无映射 undefined
 */
export function contextLocalProtocolOptions(context?: ResolveContext): LocalProtocolOptions | undefined {
	return context?.localProtocolOptions;
}

/**
 * 编译读上下文：会话身份字段全链路穿线。
 * @param session 会话形状
 * @returns 路由读上下文
 */
export function sessionResolveContext(session: IdeUrlSessionShape): ResolveContext {
	return {
		cwd: session.workspaceRoot,
		sessionFile: session.sessionFile,
		sessionId: session.threadId,
		signal: session.signal,
		localProtocolOptions: session.localProtocolOptions,
		skills: session.skills,
		rules: session.rules,
		attachments: session.attachments,
		skipDirectoryListing: session.skipDirectoryListing,
		settingsApproval: session.settingsApproval,
		alwaysAllow: session.alwaysAllow,
		taskDepth: session.taskDepth,
		getSessionBranch: session.getSessionBranch,
		experimentalContextManagement: session.experimentalContextManagement,
		// info 只读聚焦会话：源工件目录穿线到路由上下文（受限作用域）
		...(session.seanceSourceArtifactsDir
			? { seanceSourceArtifactsDir: session.seanceSourceArtifactsDir }
			: {}),
	};
}

/**
 * 写操作工具调用的派发描述（设备派发转发给被包裹工具）。
 */
export interface IdeUrlToolCall {
	/** 工具调用 id */
	id: string;
	/** 流式更新回调 */
	onUpdate?: (update: { details?: unknown }) => void;
	/** 工具上下文（xdevApproved 打标载体） */
	context?: UrlToolContext;
}

/**
 * 编译写上下文：镜像读上下文并附带派发本次写操作的工具调用。
 * @param session 会话形状
 * @param opts 写选项（signal 与 toolCall 覆盖会话级缺省）
 * @returns 路由写上下文
 */
export function sessionWriteContext(
	session: IdeUrlSessionShape,
	opts?: { signal?: AbortSignal; toolCall?: IdeUrlToolCall },
): WriteContext {
	return {
		cwd: session.workspaceRoot,
		signal: opts?.signal ?? session.signal,
		localProtocolOptions: session.localProtocolOptions,
		session: buildUrlToolSession(session),
		toolCall: opts?.toolCall,
		settingsApproval: session.settingsApproval,
		alwaysAllow: session.alwaysAllow,
		taskDepth: session.taskDepth,
	};
}

/**
 * 会话形状 → 工具会话最小面（设备派发、proc 写所需的会话绑定）。
 * @param session 会话形状
 * @returns 工具会话
 */
export function buildUrlToolSession(session: IdeUrlSessionShape): UrlToolSession {
	return {
		threadId: session.threadId,
		signal: session.signal,
		// info help:// 文档主题解析（工具名 → 主题映射；缺省时按设备工具表兜底）
		getToolDocTopics: (name) => session.toolDocTopics?.[name],
	};
}

/**
 * 读取工具上下文的已审批打标（外层写门批准后设置）。
 * @param context 工具上下文
 * @returns 已审批时 true
 */
export function isXdevApproved(context: UrlToolContext | undefined): boolean {
	return context?.xdevApproved === true;
}

/**
 * 档位重解析回写：内层工具重新解析 tier 时经此回调回写派发元数据。
 * @param context 工具上下文
 * @returns 回调（未设置时 undefined）
 */
export function xdevTierResolver(context: UrlToolContext | undefined): ((tier: UrlToolTier) => void) | undefined {
	return context?.onXdevTierResolved;
}
