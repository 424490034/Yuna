// info FeatureChatParams — 所有 Feature（Edge/Terminal/Desktop/Wallpaper）通用对话参数基类型
// info 各 Feature 的 ChatParams 接口 extends 此基类型，追加各自特有字段
// info 消除"EdgeChatParams 被当作通用类型"的架构债（TD-F40-001）

import type { AttachmentFile } from './fileUtils';

// info 基础历史消息项（支持可选附件，用于多模态上下文重建）
export interface FeatureHistoryItem {
  // info 角色
  role: 'user' | 'assistant';
  // info 消息内容
  content: string;
  // info 附件文件列表（仅 user 消息可能有，用于多模态上下文重建）
  files?: AttachmentFile[];
}

// info Feature 通用对话参数基类型
// info Edge/Terminal/Desktop/Wallpaper 的 ChatParams 均继承此类型
export interface FeatureChatParams {
  // info 用户消息
  message: string;
  // info 历史消息
  // info @deprecated 历史来源统一为后端 DB（单一权威源），前端不再注入 history
  // info 各 Agent.chat 内部通过 sessionManager.getMessages(conversationId) 回读 DB
  history?: FeatureHistoryItem[];
  // info 会话 ID（会话历史键，与运行时上下文解耦）
  conversationId?: string;
  // info 中止信号
  signal?: AbortSignal;
  // info 流执行单元 ID（多轮审批时每轮唯一，避免 toolCallId 冲突）
  streamExecutionId?: string;
  // info 指定账户 ID（用于按请求切换模型，对应 Provider 账户 ID）
  modelId?: string;
  // info 温度参数（0-2，默认取 Provider 默认值）
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度（仅 reasoning 模型有效）
  reasoningEffort?: string;
  // info 附件文件列表（优先 path 本地路径；无路径时回退 data base64）
  files?: AttachmentFile[];
  // info 最大工具调用步数覆盖（默认由 Agent 配置决定）
  maxSteps?: number;
  // info 运行时模式：各 Feature 定义自己的字面量类型（app/terminal: 'default' | 'plan'; edge: 'auto' | 'explore' | 'ask'）
  permissionMode?: string;
  // info 分支消息父锚点 ID（regenerate/resend 时传入，告知后端将新响应关联到此消息为父节点）
  parentAnchorId?: string;
  // info 渲染端生成的用户消息 ID（存在时主进程按此 ID 持久化，统一渲染端/DB 两套 ID 体系，分支重生成依赖此一致性）
  clientMessageId?: string;
  // info 跳过用户消息持久化（工具审批续轮专用：续轮的"继续消息"是合成上下文，不落库）
  skipUserPersist?: boolean;
  // info steer 续跑轮上下文过滤标记（D8）：构建 contextMessages 时排除该消息行，
  // info steer 文本经 userMessage 参数注入，避免模型看到两次
  steerExcludeMessageId?: string;
  // info 选中的知识库 ID 列表（用于知识库搜索工具限制范围）
  knowledgeBaseIds?: number[];
  // info 实体引用列表（@ 面板选择的对话引用）
  references?: { id: string; promptText: string }[];
  // info 网络搜索开关（前端 composer 工具栏切换，注入 assistant settings 供 provider 消费）
  webSearch?: boolean;
  // info 快速模式（前端 composer 切换，透传 assistant settings）
  fastMode?: boolean;
  // info P1 Plan 模式专用 — 计划模型 ID
  planModelId?: string;
  // info P1 Plan 模式专用 — 小模型 ID
  smallModelId?: string;
  // info 参考项目路径（$ workspace token，限制运行时执行范围）
  cwd?: string;
}
