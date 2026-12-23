// 共享聊天 UI 的注入式适配类型：所有文案、数据、动作均由宿主注入，组件自身不依赖任何宿主运行时
import type { ComponentProps, ReactNode } from 'react';
import type { Components } from 'react-markdown';

/** 文案注入函数：key 为语义键，fallback 为缺省文案，宿主可据此接入自有翻译体系 */
export interface ChatUiT {
	(key: string, fallback: string): string;
}

/** 模型胶囊中的单个可选模型 */
export interface ChatUiModel {
	/** 模型唯一标识 */
	id: string;
	/** 展示名称 */
	label: string;
	/** 次要说明（请求名、供应商等） */
	description?: string;
}

/** 斜杠命令提示项 */
export interface ChatUiSlashCommand {
	/** 命令名（含斜杠前缀） */
	name: string;
	/** 命令说明 */
	description?: string;
}

/** 输入区附件（图片或文件） */
export interface ChatUiAttachment {
	/** 附件唯一标识 */
	id: string;
	/** 附件展示名 */
	name: string;
	/** 附件类型 */
	kind: 'image' | 'file';
	/** 缩略图地址 */
	thumbnailUrl?: string;
	/** 原始地址（点击查看大图） */
	url?: string;
}

/** 工具步骤状态 */
export type ChatUiToolStatus = 'pending' | 'running' | 'done' | 'error';

/** 工具执行影响的文件变更 */
export interface ChatUiToolChange {
	/** 文件路径 */
	path: string;
	/** 新增行数 */
	additions: number;
	/** 删除行数 */
	deletions: number;
	/** 统一 diff 文本 */
	diff?: string;
	/** 新内容（新建/覆盖写入） */
	newStr?: string;
	/** 是否新建文件 */
	isNew?: boolean;
}

/** 设备调用（xd://）派生数据 */
export interface ChatUiXdevDispatch {
	/** 设备工具名 */
	tool: string;
	/** 执行模式：执行 / 文档 */
	mode: 'execute' | 'help';
	/** 校验后的设备入参 */
	args?: Record<string, unknown>;
	/** 权限层：读 / 写 / 执行 */
	tier?: 'read' | 'write' | 'exec';
	/** 只读提示 */
	readOnlyHint?: boolean;
}

/** 单个工具执行步骤 */
export interface ChatUiToolStep {
	/** 步骤唯一标识 */
	id: string;
	/** 步骤标题 */
	title: string;
	/** 步骤状态 */
	status: ChatUiToolStatus;
	/** 步骤状态文案（缺省按状态取内置文案） */
	statusLabel?: string;
	/** 步骤详情（自定义卡片可消费） */
	detail?: string;
	/** 工具名 */
	name?: string;
	/** 工具入参 */
	args?: unknown;
	/** 工具结果文本 */
	result?: string;
	/** 工具是否成功 */
	success?: boolean;
	/** 失败信息 */
	error?: string;
	/** 文件变更（含统一 diff） */
	changes?: ChatUiToolChange[];
	/** 执行退出码 */
	exitCode?: number;
	/** 执行耗时（毫秒） */
	durationMs?: number;
	/** 是否超时 */
	timedOut?: boolean;
	/** 附加提示 */
	notice?: string;
	/** 流式工具入参片段（JSON 文本，生成中显示） */
	inputStream?: string;
	/** 设备调用派生数据（存在时渲染 xdev 专属卡） */
	xdev?: ChatUiXdevDispatch;
}

/** 一轮内的工具步骤分组 */
export interface ChatUiToolGroupPart {
	/** 内容块类型 */
	kind: 'tool-group';
	/** 分组唯一标识 */
	id?: string;
	/** 分组内步骤列表 */
	steps: ChatUiToolStep[];
	/** 分组标题（缺省展示「N 步」） */
	label?: string;
	/** 是否默认折叠 */
	defaultCollapsed?: boolean;
}

/** 思考过程内容块 */
export interface ChatUiThinkingPart {
	/** 内容块类型 */
	kind: 'thinking';
	/** 内容块唯一标识 */
	id?: string;
	/** 思考正文 */
	content: string;
	/** 折叠标题（缺省展示「思考过程」） */
	label?: string;
	/** 是否默认折叠 */
	defaultCollapsed?: boolean;
}

/** 正文 markdown 内容块 */
export interface ChatUiTextPart {
	/** 内容块类型 */
	kind: 'text';
	/** 内容块唯一标识 */
	id?: string;
	/** markdown 正文 */
	content: string;
}

/** assistant 消息内容块联合 */
export type ChatUiAssistantPart = ChatUiTextPart | ChatUiThinkingPart | ChatUiToolGroupPart;

/** 生成中止原因 */
export type ChatUiStoppedReason = 'error' | 'aborted';

/** 分隔提示消息 */
export interface ChatUiDividerMessage {
	/** 消息类型 */
	kind: 'divider';
	/** 消息唯一标识 */
	id?: string;
	/** 分隔文案 */
	label: string;
}

/** 用户消息 */
export interface ChatUiUserMessage {
	/** 消息类型 */
	kind: 'user';
	/** 消息唯一标识 */
	id?: string;
	/** 文本正文 */
	content: string;
	/** 附件列表 */
	attachments?: ChatUiAttachment[];
	/** 是否可点击进入编辑态 */
	editable?: boolean;
}

/** 助手消息 */
export interface ChatUiAssistantMessage {
	/** 消息类型 */
	kind: 'assistant';
	/** 消息唯一标识 */
	id?: string;
	/** 内容块列表 */
	parts: ChatUiAssistantPart[];
	/** 中止原因（存在时展示中止标记） */
	stopped?: ChatUiStoppedReason;
	/** 中止标记文案（缺省按原因取内置文案） */
	statusLabel?: string;
}

/** 消息联合类型 */
export type ChatUiMessage = ChatUiUserMessage | ChatUiAssistantMessage | ChatUiDividerMessage;

/** 轮次动作标识 */
export type ChatTurnActionId = 'copy' | 'retry' | 'edit' | 'continue' | 'rewind';

/** 单个轮次动作项 */
export interface ChatTurnAction {
	/** 动作标识 */
	id: ChatTurnActionId;
	/** 动作文案 */
	label: string;
	/** 是否可用（缺省可用） */
	enabled?: boolean;
}

/** 轮次动作回调携带的消息定位信息 */
export interface ChatUiMessageRef {
	/** 消息在列表中的索引 */
	index: number;
	/** 消息唯一标识 */
	id?: string;
	/** 消息角色 */
	role: 'user' | 'assistant';
}

/** 块级渲染分发键：宿主按此键注入专属卡片渲染器 */
export type ChatUiMarkdownBlockKind =
	| 'markdown'
	| 'thinking'
	| 'toolCard'
	| 'diff'
	| 'edit'
	| 'debug'
	| 'media'
	| 'command'
	| 'error'
	| 'widget'
	| 'xdev'
	| 'activityGroup'
	| 'activity'
	| 'preflight'
	| 'streamingCode'
	| 'planTodo';

/** 内容块基类：kind 决定注册表分发，data 为宿主与渲染器约定的载荷 */
export interface ChatUiMarkdownBlockBase {
	/** 块类型（渲染注册表键） */
	kind: ChatUiMarkdownBlockKind;
	/** 块唯一标识 */
	id?: string;
	/** 块载荷（由宿主解析并与渲染器约定） */
	data?: unknown;
}

/** 共享默认内容块类型别名：宿主未声明专属块时使用 */
export type ChatUiMarkdownBlock = ChatUiMarkdownBlockBase;

/** 块渲染上下文：渲染期间由共享内核补齐 */
export interface ChatUiMarkdownRenderContext {
	/** 块在本次渲染列表中的索引 */
	index: number;
	/** 宿主透传的原始正文 */
	content: string;
}

/** 单个块渲染器：返回该块的 React 节点 */
export type ChatUiMarkdownBlockRenderer<TBlock extends ChatUiMarkdownBlockBase = ChatUiMarkdownBlock> = (
	block: TBlock,
	context: ChatUiMarkdownRenderContext,
) => ReactNode;

/** 围栏代码块渲染参数：共享内核解析出语言与纯文本后交给宿主渲染 */
export interface ChatUiCodeFenceRenderArgs {
	/** 围栏语言名（无语言时为空串） */
	language: string;
	/** 围栏代码纯文本 */
	code: string;
	/** 内层 code 元素类名（含 language-xxx） */
	codeClassName?: string;
	/** 外层 pre 属性（已剔除 children） */
	preProps: Omit<ComponentProps<'pre'>, 'children'>;
}

/** 围栏代码块渲染器 */
export type ChatUiCodeFenceRenderer = (args: ChatUiCodeFenceRenderArgs) => ReactNode;

/** 块渲染注册表：codeFence 负责围栏代码，其余键按块类型分发 */
export interface ChatUiMarkdownRenderers<TBlock extends ChatUiMarkdownBlockBase = ChatUiMarkdownBlock> {
	/** 围栏代码块渲染器（markdown 内部） */
	codeFence?: ChatUiCodeFenceRenderer;
	/** 正文 markdown 块 */
	markdown?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 思考块 */
	thinking?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 通用工具卡 */
	toolCard?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 差异卡 */
	diff?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 文件编辑卡 */
	edit?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 调试卡 */
	debug?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 媒体附件卡 */
	media?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 命令卡 */
	command?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 错误气泡 */
	error?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 可视化组件块 */
	widget?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 设备调用卡 */
	xdev?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 活动分组卡 */
	activityGroup?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 单条活动行 */
	activity?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 过程区壳 */
	preflight?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 流式围栏代码块 */
	streamingCode?: ChatUiMarkdownBlockRenderer<TBlock>;
	/** 计划待办列表 */
	planTodo?: ChatUiMarkdownBlockRenderer<TBlock>;
}

/** markdown 元素映射覆盖项：宿主可替换链接、表格等默认元素渲染 */
export type ChatUiMarkdownComponents = Components;

/** 输入区外壳变体：堆叠、追问栏、编辑器主栏 */
export type ChatUiComposerVariant = 'stacked' | 'followup' | 'hero';

/** 受控输入根渲染上下文：外壳补齐输入框需要的展示属性 */
export interface ChatUiComposerInputContext {
	/** 占位文案 */
	placeholder: string;
	/** 是否整体禁用 */
	disabled: boolean;
	/** 输入根类名（含变体样式） */
	className: string;
}

/** 发送按钮渲染状态：外壳补齐发送与停止的展示态与动作 */
export interface ChatUiComposerSendState {
	/** 是否正在生成 */
	streaming: boolean;
	/** 是否处于停止请求中 */
	stopping: boolean;
	/** 是否处于发送请求中 */
	sending: boolean;
	/** 是否可发送 */
	canSend: boolean;
	/** 按钮标题 */
	title: string;
	/** 触发发送 */
	send: () => void;
	/** 触发停止 */
	stop: () => void;
}
