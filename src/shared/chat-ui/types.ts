// 共享聊天 UI 的注入式适配类型：所有文案、数据、动作均由宿主注入，组件自身不依赖任何宿主运行时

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
