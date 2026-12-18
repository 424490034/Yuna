/**
 * 内部 URL 协议路由类型契约。
 *
 * 每个 scheme 对应一个 ProtocolHandler 注册到路由器；SchemeSpec 声明消费契约
 * （backing / 选择器 / 写策略），工具侧经路由器统一消费而非按 scheme 名分支；
 * system 段文档面由各 handler 的 promptDoc 提供。
 */

/**
 * 设备派发渲染快照（xd:// 写操作附加到转录卡片的形状）。
 */
export interface XdevRenderDispatch {
	/** 被派发的设备名 */
	tool: string;
	/** 派发形态（execute=执行 / help=返回文档） */
	mode: 'execute' | 'help';
	/** 校验后的设备参数 */
	args?: Record<string, unknown>;
	/** 审批档位（解析失败或缺省时缺省） */
	tier?: UrlToolTier;
	/**
	 * 被派发工具的只读声明（工具元数据 readOnlyHint；未声明时缺省）。
	 * 派发时刻采集，渲染层据此按只读归类本次调用。
	 */
	readOnlyHint?: boolean;
	/** 内层工具执行的原始结果细节 */
	inner?: unknown;
}

/**
 * 后台任务写操作渲染快照（proc:// 写操作产出，最小形状）。
 */
export interface ProcWriteDetails {
	/** 目标任务 id */
	jobId?: string;
	/** 写操作种类（stdin/kill/mode） */
	action?: string;
	/** 供卡片展示的摘要行 */
	summary?: string;
}

/**
 * 后台任务读操作渲染快照（proc:// 读产出，最小形状）。
 */
export interface ProcReadDetails {
	/** 任务 id */
	jobId?: string;
	/** 状态摘要行 */
	summary?: string;
}

/**
 * 设置读操作渲染快照（cfg:// 读产出，转录卡片消费）。
 */
export interface CfgReadDetails {
	/** 读取的点分设置路径或命名空间；整树读取为空串 */
	path: string;
	/** 列表中的设置条目数 */
	count: number;
	/** 有效值与 schema 默认值不同的条目数 */
	modified: number;
}

/** 设置写结果档位（cfg:// 写产出） */
export type CfgWriteOutcome = 'applied' | 'declined' | 'unchanged';

/**
 * 设置写操作渲染快照（cfg:// 写产出，转录卡片消费；值为展示格式，凭据已脱敏）。
 */
export interface CfgWriteDetails {
	/** 点分设置路径 */
	path: string;
	/** 是否持久化到配置文件（而非仅会话作用域） */
	save: boolean;
	/** 写前值（展示格式） */
	previous: string;
	/** 写入值（展示格式） */
	value: string;
	/** 写结果档位 */
	outcome: CfgWriteOutcome;
	/** 持久化后被更高优先级层遮蔽时的有效值 */
	effective?: string;
}

/**
 * 转录卡片渲染状态（handler 写操作附加到 write 工具结果上的结构化快照）。
 * 按 yuna 渲染能力裁剪：仅保留 xdev 与 proc 两个分支。
 */
export interface InternalWriteDetails {
	/** 设备派发渲染快照（xd:// 写操作产出） */
	xdev?: XdevRenderDispatch;
	/** 后台任务写操作渲染快照（proc:// 写操作产出） */
	proc?: ProcWriteDetails;
	/** 设置写操作渲染快照（cfg:// 写操作产出） */
	cfg?: CfgWriteDetails;
	/** 写操作实际落盘的绝对路径（供转录卡片文件链接） */
	resolvedPath?: string;
}

/**
 * handler 自有写操作对模型可见的结果。
 * 整体替换 write 工具默认的「成功写入 N 字节」结果。
 */
export interface InternalWriteResult {
	/** 结果内容块（文本/图片） */
	content: Array<UrlTextContent | UrlImageContent>;
	/** 转录渲染细节（可选） */
	details?: InternalWriteDetails;
	/** 是否错误结果 */
	isError?: boolean;
	/** 是否无价值结果（模型侧不重复尝试） */
	useless?: boolean;
}

/**
 * 结果内容块形状（与 ai SDK 文本块结构等价的最小内联定义）。
 */
export interface UrlTextContent {
	/** 块类型（恒为 text） */
	type: 'text';
	/** 文本正文 */
	text: string;
}

/**
 * 图片内容块形状（最小内联定义）。
 */
export interface UrlImageContent {
	/** 块类型（恒为 image） */
	type: 'image';
	/** 图片 MIME 类型 */
	mimeType?: string;
	/** 图片数据 */
	data: string;
}

/**
 * scheme 资源存在形态。
 * - file：解析内容即 locate 返回文件的逐字节内容；read 走文件管道（分页/图片等）
 * - virtual：内容由 handler 渲染（仍可 locate 出后备文件供搜索）
 * - remote：内容在远端，永不可本地定位
 * - device：会话绑定控制面（进程、工具设备）
 */
export type SchemeBacking = 'file' | 'virtual' | 'remote' | 'device';

/**
 * URL 之后的读选择器语法。
 * - lines：尾部 `:<selector>` 链是读选择器（`artifact://3:raw:1-50`）
 * - none：永不剥离，URL 按原样传递
 * - opaque：服务端定义的 URI，可能合法地以选择器形态结尾（mcp://）
 */
export type SchemeSelectors = 'lines' | 'none' | 'opaque';

/**
 * 可写 scheme 的变更类别；驱动 plan 模式与 device-only 写门。
 * - workspace：变更用户/外部状态；plan 模式与 device-only 会话阻止
 * - sandbox：会话 scratch 空间（local://）；plan 模式与 device-only 会话放行
 * - coordination：对等消息（agent://）；恒放行
 * - device：工具设备派发（xd://）；恒放行，设备自执行其策略
 * - reply：仅产生对等回复的写（out:// 类）；不改工作区，只读模式放行
 */
export type SchemeWriteScope = 'workspace' | 'sandbox' | 'coordination' | 'device' | 'reply';

/**
 * 审批档位（工具审批门 tier 的最小定义）。
 */
export type UrlToolTier = 'read' | 'write' | 'exec';

/**
 * 工具执行更新回调（设备派发内层工具的部分流式更新）。
 */
export type UrlToolUpdateCallback = (update: {
	/** 更新载荷（部分结果文本） */
	details?: unknown;
}) => void;

/**
 * 工具调用上下文（写门打标 xdevApproved 的载体）。
 */
export interface UrlToolContext {
	/** 审批标记：外层写门按设备 tier 通过后打标，内层工具据此短路二次审批 */
	xdevApproved?: boolean;
	/** 审批键对应的规范设备名：内层工具仅在键与自身规范名一致时短路，防止跨目标复用 */
	xdevPolicyKey?: string;
	/** 档位重解析回调：内层工具重新解析 tier 时回写派发元数据 */
	onXdevTierResolved?: (tier: UrlToolTier) => void;
	/** 任意扩展载荷 */
	[key: string]: unknown;
}

/**
 * 工具会话最小面（设备派发、proc 写操作所需的会话绑定）。
 */
export interface UrlToolSession {
	/** 线程 id */
	threadId?: string;
	/** 轮次中止信号 */
	signal?: AbortSignal;
	/** 按名解析工具实例（设备执行需要；可携带文档主题） */
	getToolByName?: (name: string) => { name: string; description?: string; docTopics?: Record<string, string> } | undefined;
	/**
	 * 按名解析工具文档主题（help://<tool>/<topic> 数据源）。
	 * 装配侧注入后，help:// 不依赖 xd 设备是否启用。
	 */
	getToolDocTopics?: (name: string) => Record<string, string> | undefined;
	/**
	 * xd:// 设备状态（装配侧注入；handler 经形状校验消费）。
	 * 以结构化字段承载而非 unknown 断言，保持协议契约显式。
	 * 必须为完整状态（builtInNames 参与清单目录渲染）。
	 */
	xdevState?: {
		/** 规范工具映射 */
		tools: Map<string, unknown>;
		/** 挂载设备名集合 */
		mountedNames: Set<string>;
		/** 内置设备名集合（第三方元数据判定） */
		builtInNames: Set<string>;
		/** 顶层激活判定 */
		isActive: (name: string) => boolean;
		/** 执行装饰器（权限门等；动态派发路径消费） */
		decorateExecution?: (tool: never) => unknown;
	};
}

/**
 * 可写 scheme 的写策略。只读 scheme 上不存在。
 */
export interface SchemeWritePolicy {
	/**
	 * 谁执行写入。
	 * - file：工具对 locate 返回的路径执行文件写入（handler 无 write 钩子）
	 * - handler：由 handler 的 write 钩子执行（设备派发、stdin、状态写）
	 */
	via: 'file' | 'handler';
	/**
	 * text：模型创作文本；写工具剥除复制的 hashline 展示前缀，
	 * 且非 device scheme 拒绝以读截断提示结尾的内容
	 * verbatim：原始载荷（消息、stdin）；两种变换均不适用
	 */
	payload: 'text' | 'verbatim';
	/** 变更类别（见 SchemeWriteScope） */
	scope: SchemeWriteScope;
	/**
	 * 针对 URL 的写操作审批档位。
	 * 返回决策对象时可携带 policyKey（按具体设备粒度匹配审批规则）与拒绝原因。
	 */
	tier(
		url: InternalUrl,
		content: string | undefined,
		session: UrlToolSession | undefined,
	): UrlToolTier | { tier: UrlToolTier; policy?: string; reason?: string; policyKey?: string };
	/**
	 * scheme 可接受的最大写载荷（UTF-8 字节）；超出即拒（协议规范的 shell 写超限语义）。
	 * 缺省不限制。
	 */
	maxBytes?: number;
	/** true 时 write 可省略 content（如 proc://<id>/kill） */
	contentOptional?(url: InternalUrl): boolean;
	/**
	 * true 时该写操作仅取消后台工作（proc://<id>/kill），过 plan 模式与
	 * device-only 门的方式与 coordination 类别一致；审批仍按 tier 执行。
	 */
	cancels?(url: InternalUrl): boolean;
}

/**
 * scheme 的声明性事实。供工具（路由、审批、门禁）、渲染层（选择器剥离、转录卡片）消费。
 */
export interface SchemeSpec {
	/** 资源存在形态 */
	backing: SchemeBacking;
	/** 读选择器语法档位 */
	selectors: SchemeSelectors;
	/** authority 尾部 `:N` 是端口而非选择器（ssh://host:2222） */
	portAuthority?: boolean;
	/** authority 是单一根下首段路径（local://a/b），glob 可从该处开始 */
	pathAuthority?: true;
	/** 解析资源默认不可变性；单个资源可按 URL 覆盖 */
	immutable: boolean;
	/** 资源属会话产物存储（artifact://）；locate 出的读页跳过产物溢出 */
	artifactStore?: true;
	/** 读操作审批档位（默认 read） */
	readTier?: UrlToolTier;
	/** 读输出绕过结果截断上限（skill:// 指令正文） */
	unbounded?: boolean;
	/** 渲染层可 locate 出本地路径做超链接：locate 本地、廉价、不发起网络 */
	linkable?: boolean;
	/** 转录读卡片折叠为普通文件样式（xd://） */
	compactTranscript?: boolean;
	/** read 剥离尾部 `?q=<问题>` 作为图片提问（local://、attachment://） */
	imageQuestion?: true;
	/** 误拼别名：单斜杠 `scheme:/x` 与路径前缀 `/cwd/scheme://x`（local://） */
	singleSlashAlias?: true;
	/**
	 * 命令改写是否接管该 scheme（默认 true）。
	 * 传输类 scheme（如 ssh://）在外部命令参数中应按字面量交给真实命令，
	 * 声明 false 后 `git clone ssh://…` 不再被改写为宿主路径。
	 */
	shellRewrite?: boolean;
	/** 写策略（只读 scheme 缺省） */
	write?: SchemeWritePolicy;
}

/** locate 的选项。 */
export interface LocateOptions {
	/** 定位目录形态（skill://<name> → 技能基目录而非 SKILL.md） */
	directory?: boolean;
	/** 条目尚不存在时也返回路径（写/bash 目标）；绝不创建任何东西 */
	create?: boolean;
	/** 调用方需要本地文件：现在报告未命中而非推迟到远端解析 */
	localOnly?: boolean;
}

/** 结构化目录条目类型（协议规范文件系统线格式的最小内联定义） */
export type UrlDirectoryFileType = 'file' | 'dir' | 'symlink' | 'fifo' | 'socket' | 'char' | 'block';

/**
 * 结构化目录条目（readDirectory 钩子返回形状）。
 * 条目名为原始 basename，不含路径前缀。
 */
export interface UrlDirectoryEntry {
	/** 条目名（原始 basename） */
	name: string;
	/** 条目类型 */
	fileType: UrlDirectoryFileType;
}

/**
 * 会话事实快照，决定 system 段广告哪些 scheme。
 * 每次 prompt 构建构建一次；handler 在 promptDoc 中仅读这些字段。
 */
export interface SchemeHost {
	/** 已加载技能可经激活工具读取 */
	skillUriAccess: boolean;
	/** 可经 rule:// 寻址的规则数量 */
	ruleCount: number;
	/** 活跃记忆后端 id；关闭时缺省 */
	memoryBackend?: string;
	/** 安全扫描是否启用 */
	securityEnabled: boolean;
	/** 本会话用户审批设置写操作（yuna 首期恒 false） */
	settingsApproval: boolean;
	/** 对等回复类写（reply 档）在本会话可达（缺省 false 不广告） */
	outReplies?: boolean;
	/** 本轮存在读工具：可经 help://read/urls 按需读取子路径语法 */
	readTool?: boolean;
}

/**
 * 协议 handler 返回的原始资源载荷。
 * 路由器以 SchemeSpec.immutable 兜底 InternalResource.immutable，
 * handler 仅在按 URL 覆盖时显式设置。
 */
export interface InternalResource {
	/** 解析的规范 URL */
	url: string;
	/** 解析出的文本内容 */
	content: string;
	/** MIME 类型：text/markdown、application/json 或 text/plain */
	contentType: 'text/markdown' | 'application/json' | 'text/plain';
	/** 内容字节大小 */
	size?: number;
	/** 底层文件系统路径（调试用，不暴露给模型） */
	sourcePath?: string;
	/** 摘录内容在源文件中的首行偏移（选择器仍相对 content 计算） */
	sourceStartLine?: number;
	/** 解析附加说明 */
	notes?: string[];
	/** 仅转录渲染用的结构化快照 */
	details?: {
		/** 后台任务读快照 */
		proc?: ProcReadDetails;
		/** 设置读快照 */
		cfg?: CfgReadDetails;
		/** 无前缀文本 + 行号偏移（内容带行前缀时供渲染卡片使用） */
		display?: { text: string; startLine: number; lineNumbers?: Array<number | null> };
	};
	/**
	 * value 标记离散提取值（agent://<id>/<json-path>），read 原样返回：
	 * 无行选择器、无分页。缺省为 document。
	 */
	shape?: 'document' | 'value';
	/**
	 * true 时解析内容不可被模型编辑（封存产物、机器生成摘要等）。
	 * 不可变资源抑制 hashline 锚点等编辑辅助；可变资源（如 local://）按可编辑文件对待。
	 */
	immutable?: boolean;
	/** 按 URL 覆盖 SchemeSpec.unbounded（经 skill:// 读取的 MCP 资源） */
	unbounded?: boolean;
	/**
	 * true 时资源是目录列表而非文件内容。
	 * 无 sourcePath 时 search 拒绝 grep 此类资源——远端目录列表文本
	 * 绝不能被误当作目录内容。
	 */
	isDirectory?: boolean;
}

/**
 * 单个 scheme:// URL 的 host/path 补全候选，由 handler 的 complete 钩子产出。
 */
export interface UrlCompletion {
	/** scheme:// 之后跟随的文本（如 `humanizer`、`subdir/data.json`） */
	value: string;
	/** 下拉框展示标签；缺省用 value */
	label?: string;
	/** 候选旁展示的一行描述 */
	description?: string;
}

/**
 * 远端搜索查询（handler 在远端执行单条命令时使用）。
 */
export interface UrlRemoteSearchQuery {
	/** 搜索类型：grep 内容正则 / glob 路径通配 */
	kind: 'grep' | 'glob';
	/** grep 内容正则（glob 时为通配模式，供调用方过滤） */
	pattern: string;
	/** grep 是否大小写敏感（缺省敏感） */
	caseSensitive?: boolean;
}

/**
 * 远端搜索命中（内容为该文件的命中行块；glob 时为空）。
 */
export interface UrlRemoteSearchHit {
	/** 叶子文档 URL */
	url: string;
	/** 命中内容文本 */
	content: string;
}

/**
 * 远端搜索结果。
 */
export interface UrlRemoteSearchResult {
	/** 命中清单 */
	hits: UrlRemoteSearchHit[];
	/** 远端实际扫描条目数 */
	scanned: number;
	/** 输出是否触达上限被截断 */
	truncated: boolean;
}

/**
 * 解析后的内部 URL（保留 host 原始大小写与原始字节）。
 */
export interface InternalUrl extends URL {
	/** 输入中提取的原始 host 段（保留大小写，已做一次解码尝试） */
	rawHost: string;
	/** URL 规范化前的原始 pathname（保留 ../、// 等） */
	rawPathname?: string;
	/**
	 * 本 URL 解析前的精确输入串。
	 * 供字节级 URI 匹配（如 MCP 资源 URI 按字符串全等比较）。
	 */
	rawHref?: string;
}

/**
 * 会话上下文形状（yuna 轮次上下文经 ideUrlContextCore 编译产出）。
 * 路由器穿透传入各 handler；handler 优先消费此上下文而非进程全局状态。
 */
export interface ResolveContext {
	/** 调用会话的工作区根 */
	cwd?: string;
	/** 调用会话的会话文件路径（历史/子代理寻址防跨根遮蔽） */
	sessionFile?: string;
	/** 调用会话的稳定线程 id（无会话文件时按此精确绑定） */
	sessionId?: string;
	/** 调用会话的源工件目录（补全绑定用标量；工具解析路径读会话字段） */
	seanceSourceArtifactsDir?: string;
	/** 调用方中止信号 */
	signal?: AbortSignal;
	/** 调用方 local:// 根映射（多会话宿主正确性） */
	localProtocolOptions?: LocalProtocolOptions;
	/** 调用方已加载技能（优先于进程全局技能状态） */
	skills?: readonly UrlSkillMeta[];
	/** true 时搜索遍历可跟随技能链接（仅限插件根/本地技能根内） */
	containSkillPaths?: boolean;
	/** 调用方适用的规则集（优先于进程全局快照） */
	rules?: readonly UrlRuleMeta[];
	/** 会话附件注册列表（attachment:// 编号寻址） */
	attachments?: readonly UrlAttachmentMeta[];
	/** 调用工具会话（会话绑定 scheme 必需） */
	session?: UrlToolSession;
	/** true 时昂贵的目录列举以空内容目录形状返回 */
	skipDirectoryListing?: boolean;
	/** 调用会话是否具备交互式设置审批能力（cfg:// 写门） */
	settingsApproval?: boolean;
	/** 执行策略是否为「总是允许」（cfg:// 等审批门据此与全局策略一致放行） */
	alwaysAllow?: boolean;
	/** 调用会话的子代理深度（cfg:// 写门） */
	taskDepth?: number;
	/** 当前会话分支 entry 读取器（history://current/full 数据源；缺省不支持） */
	getSessionBranch?: (threadId: string) => readonly SessionBranchEntry[] | undefined;
	/** 实验性上下文管理开关（history://current/full 门禁；缺省关闭报错） */
	experimentalContextManagement?: boolean;
}

/** 当前分支 entry 最小形状（避免 router 类型层反向依赖 session 模块） */
export interface SessionBranchEntry {
	/** entry id */
	id: string;
	/** 父 entry id */
	parentId?: string | null;
	/** 时间戳 */
	timestamp: number;
	/** entry 种类 */
	kind: string;
}

/**
 * 写操作调用方上下文（镜像 ResolveContext，共享读写状态的 handler 可接受同一形状）。
 */
export interface WriteContext {
	/** 调用会话的工作区根 */
	cwd?: string;
	/** 调用方中止信号 */
	signal?: AbortSignal;
	/** 调用方 local:// 根映射 */
	localProtocolOptions?: LocalProtocolOptions;
	/** 调用工具会话（会话绑定写操作必需） */
	session?: UrlToolSession;
	/** 调用会话是否具备交互式设置审批能力（cfg:// 写门；镜像 ResolveContext） */
	settingsApproval?: boolean;
	/** 执行策略「总是允许」（cfg:// 等审批门据此与全局策略一致放行） */
	alwaysAllow?: boolean;
	/** 调用会话的子代理深度（cfg:// 写门；镜像 ResolveContext） */
	taskDepth?: number;
	/** 派发本次写操作的 write 工具调用；设备派发（xd://）转发给被包裹工具 */
	toolCall?: {
		/** 工具调用 id */
		id: string;
		/** 流式更新回调 */
		onUpdate?: UrlToolUpdateCallback;
		/** 工具上下文（xdevApproved 打标载体） */
		context?: UrlToolContext;
	};
}

/**
 * local:// 根映射选项（ideLocalUrlCore 消费）。
 */
export interface LocalProtocolOptions {
	/** 稳定会话 id（短根派生源） */
	sessionId: string;
	/** 工件目录（scratch 根首选父目录） */
	artifactsDir?: string;
	/** 显式根覆盖（测试注入） */
	overrideRoot?: string;
}

/**
 * 技能元数据（技能面经上下文注入的最小形状）。
 */
export interface UrlSkillMeta {
	/** 技能名（skill://<name> 寻址键） */
	name: string;
	/** 技能描述 */
	description?: string;
	/** SKILL.md 绝对路径（磁盘技能；内联正文技能缺省） */
	filePath?: string;
	/** 技能基目录（相对路径寻址根；内联正文技能缺省） */
	baseDir?: string;
	/** 内联正文（无磁盘目录的运行时技能，skill://<name> 直接返回该内容） */
	inlineContent?: string;
	/** true 时不进 system 清单但可经 skill:// 读取 */
	hide?: boolean;
	/**
	 * 包裹根（插件技能 = 插件包根）：每次解析目标必须规范落在该根内
	 * （插件内 symlink 可指向同一包内文件，但不得逃出包）。
	 */
	containRoot?: string;
}

/**
 * 规则元数据（规则面经上下文注入的最小形状）。
 */
export interface UrlRuleMeta {
	/** 规则名（rule://<name> 寻址键） */
	name: string;
	/** 规则正文（frontmatter 已剥离） */
	content: string;
	/** 规则源文件路径（locate 返回值） */
	filePath?: string;
	/** 规则描述（补全候选展示用，对应 frontmatter description） */
	description?: string;
}

/**
 * 会话附件元数据（attachment://<N> 编号寻址的最小形状）。
 */
export interface UrlAttachmentMeta {
	/** 附件规范 URI（形如 attachment://1；编号匹配键） */
	uri: string;
	/** MIME 类型 */
	mimeType: string;
	/** 源文件路径（locate 返回值） */
	sourcePath?: string;
	/** 展示标签 */
	label?: string;
}

/**
 * 特定内部 URL scheme 的协议 handler（xd://、skill://、mcp:// 等）。
 */
export interface ProtocolHandler {
	/** 本 handler 处理的 scheme（不含 ://） */
	readonly scheme: string;
	/** 声明性消费契约 */
	readonly spec: SchemeSpec;
	/**
	 * 解析内部 URL 为资源。路由器以 SchemeSpec.immutable 兜底
	 * InternalResource.immutable。
	 * @param url 已解析 URL 对象
	 * @param context 调用方上下文；依赖调用者身份的 handler 必须优先消费
	 * @throws 解析失败时抛出带用户可读信息的 Error
	 */
	resolve(url: InternalUrl, context?: ResolveContext): Promise<InternalResource>;
	/**
	 * handler 自有写钩子：spec.write.via 为 handler 时恰好存在（注册时路由器强制）。
	 * 返回结果整体替换 write 工具默认结果，可携带转录展示细节。
	 */
	write?(url: InternalUrl, content: string, context?: WriteContext): Promise<InternalWriteResult | void>;
	/**
	 * 可选补全钩子：返回 scheme:// URL 的 host/path 候选。
	 * 实现必须快速且本地（每次键入触发）；返回全量有界候选，由调用方过滤。
	 */
	complete?(query?: string, context?: ResolveContext): Promise<UrlCompletion[]>;
	/**
	 * url 的本地后备文件/目录绝对路径，不物化内容。
	 * 无本地后备（虚拟/远端目标、缺条目且无 create）返回 null；
	 * 畸形 URL 与包裹违规抛错（消息与 resolve 一致）。绝不触碰网络。
	 */
	locate?(url: InternalUrl, context?: ResolveContext, options?: LocateOptions): Promise<string | null>;
	/**
	 * locate 的同步版（流式渲染等无法 await 的场景）。
	 * 不可同步解析时返回 undefined；绝不抛错。
	 */
	locateSync?(url: InternalUrl, context?: ResolveContext): string | undefined;
	/**
	 * 远端搜索（单条远端命令）：内容正则/路径通配在远端完成，避免逐目录往返。
	 * 返回 null 表示该 handler 当前无法按查询检索（调用方回退 enumerate）。
	 */
	searchRemote?(
		url: InternalUrl,
		query: UrlRemoteSearchQuery,
		context?: ResolveContext,
	): Promise<UrlRemoteSearchResult | null>;
	/**
	 * 把虚拟容器 URL 展开为可搜索的叶子文档（grep/find 用）。
	 * 叶子 url 必须经 resolve 往返成立。
	 */
	enumerate?(url: InternalUrl, context?: ResolveContext): Promise<Array<{ url: string; content: string }>>;
	/**
	 * 结构化目录遍历：返回远端/虚拟目录的即时子条目，
	 * 不渲染列表文本也不物化本地目录；条目名为原始 basename。
	 */
	readDirectory?(url: InternalUrl, context?: ResolveContext): Promise<UrlDirectoryEntry[]>;
	/**
	 * 一行 system 段文档面：host 描述的会话可用时返回文案；undefined 省略该 scheme。
	 * 仅由发出其 URL 的工具文档化的 scheme（attachment://）不实现此方法。
	 */
	promptDoc?(host: SchemeHost): string | undefined;
	/**
	 * 子路径/查询/上限等长尾语法，按需在 help://read/urls 提供；
	 * 只读取廉价进程事实，undefined 表示当前会话省略该 scheme。
	 */
	promptReference?(): string | undefined;
}
