/**
 * Inputbar 相关类型定义。
 * 对齐 cherry-studio SendMessagePayload，简化版。
 */

// info 文件 UI Part（对齐 YuanMessagePart 的 file 类型）
export interface FileUIPart {
  // info 文件名称
  name: string;
  // info MIME 类型
  type: string;
  // info base64 data URL（无本地路径时的兜底，如剪贴板粘贴图片）
  data?: string;
  // info 本地文件绝对路径（优先，供视觉/处理工具按路径读取，cherry-studio 风格）
  path?: string;
  // info 文件大小（字节）
  size: number;
  // info 唯一标识
  uid: string;
}

// info 发送消息的完整负载
export interface SendMessagePayload {
  // info 用户输入文本
  text: string;
  // info 附件文件列表
  files?: FileUIPart[];
  // info 是否启用 Web 搜索
  webSearch?: boolean;
  // info 是否启用推理链
  thinking?: boolean;
  // info @提及的模型 ID 列表
  mentionedModels?: string[];
  // info F38 子智能体切换：指定本轮使用的子智能体标识（undefined = 使用内置主 Agent）
  agentId?: string;
  // info 选中的知识库 ID 列表，用于限制搜索工具的知识库范围
  knowledgeBaseIds?: number[];
}

// info 模型信息
export interface ModelInfo {
  // info 模型唯一标识
  id: string;
  // info 模型显示名称
  name: string;
  // info 提供商标识
  providerId: string;
}
