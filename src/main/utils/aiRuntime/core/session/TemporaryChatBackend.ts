// info 临时聊天内存后端 - append-only 消息存储，不落盘
// info 用于一次性对话（翻译、摘要、命名等），进程退出后数据丢失
// info 参考 cherry-studio 的 TemporaryChatBackend + TemporaryChatService 设计
// info 适配 yuan-platform 架构：复用 PersistentMessagePart 类型，不依赖外部 service

import { v4 as uuidV4 } from 'uuid';
import { aiLogger } from '../../../logger';
import type { PersistentMessagePart, MessageStatus } from './types';

// info 临时消息结构 - 精简版 PersistentMessage，去除持久化专属字段
// info 临时聊天无消息树（无 parentId/siblingsGroupId），线性追加
export interface TemporaryMessage {
  // info 消息唯一标识
  id: string;
  // info 所属话题 ID
  topicId: string;
  // info 角色
  role: 'user' | 'assistant' | 'system';
  // info 文本内容
  content: string;
  // info 结构化 parts（工具调用/推理/错误等，可选）
  parts?: PersistentMessagePart[];
  // info 消息状态
  status: MessageStatus;
  // info 模型 ID（assistant 消息携带，用于 UI 显示）
  modelId?: string;
  // info 创建时间戳
  createdAt: number;
}

// info appendMessage 的输入 - 省略 id/createdAt/topicId（由后端生成）
export type AppendMessageInput = Omit<TemporaryMessage, 'id' | 'createdAt' | 'topicId'>;

// info persistAssistant 的输入 - 与持久化后端接口对齐
export interface PersistAssistantInput {
  // info 最终消息（流结束时的累积内容，可选 - 流错误时可能为空）
  finalMessage?: { content: string; parts?: PersistentMessagePart[] };
  // info 终态状态：success=成功 / paused=暂停 / error=错误
  status: 'success' | 'paused' | 'error';
  // info 模型 ID（多模型场景携带）
  modelId?: string;
  // info 显式 stats 覆盖（通常 undefined）
  stats?: unknown;
}

// info TemporaryChatBackend 构造选项
export interface TemporaryChatBackendOptions {
  // info 话题 ID
  topicId: string;
  // info 模型 ID（可选，用于 persistAssistant 时填充）
  modelId?: string;
}

// info 临时聊天内存后端
// info 核心职责：
// info   1. 内存 Map 存储话题消息（append-only）
// info   2. 提供 appendMessage/getMessages/clearTopic 管理接口
// info   3. 提供 persistAssistant 持久化后端适配接口
// info   4. 不落盘，进程退出后数据丢失
export class TemporaryChatBackend {
  // info 话题存储：topicId -> 消息列表
  // info 静态 Map 让同进程内多个实例共享数据，与 cherry-studio 单例模式一致
  private static readonly topics: Map<string, TemporaryMessage[]> = new Map();

  // info 本实例绑定的话题 ID（persistAssistant 使用）
  private readonly topicId: string;
  // info 本实例绑定的模型 ID（persistAssistant 时填充到消息）
  private readonly modelId?: string;

  constructor(opts: TemporaryChatBackendOptions) {
    this.topicId = opts.topicId;
    this.modelId = opts.modelId;
  }

  // info ============ 话题管理 ============

  // info 创建临时话题 - 注册到内存 Map
  // info 幂等：已存在时不覆盖（保留已有消息）
  static createTopic(topicId: string): void {
    if (!TemporaryChatBackend.topics.has(topicId)) {
      TemporaryChatBackend.topics.set(topicId, []);
      aiLogger.info(`[TemporaryChatBackend] 创建临时话题: ${topicId}`);
    }
  }

  // info 判断话题是否存在（静态方法 - 供 Provider 路由判断）
  static hasTopic(topicId: string): boolean {
    return TemporaryChatBackend.topics.has(topicId);
  }

  // info 清除话题（静态方法 - 供 Provider 调用）
  static clearTopic(topicId: string): void {
    const existed = TemporaryChatBackend.topics.delete(topicId);
    if (existed) {
      aiLogger.info(`[TemporaryChatBackend] 清除临时话题: ${topicId}`);
    }
  }

  // info 获取话题消息列表（静态方法 - 供 Provider 读取历史）
  static getMessages(topicId: string): TemporaryMessage[] {
    return TemporaryChatBackend.topics.get(topicId) ?? [];
  }

  // info 追加消息到话题（静态方法 - 核心 append 操作）
  static appendMessage(
    topicId: string,
    input: AppendMessageInput,
  ): TemporaryMessage {
    if (!TemporaryChatBackend.topics.has(topicId)) {
      throw new Error(`临时话题不存在: ${topicId}`);
    }

    const message: TemporaryMessage = {
      id: TemporaryChatBackend.generateId(),
      topicId,
      role: input.role,
      content: input.content,
      parts: input.parts,
      status: input.status,
      modelId: input.modelId,
      createdAt: Date.now(),
    };

    const list = TemporaryChatBackend.topics.get(topicId);
    // info 双重校验：hasTopic 与 get 之间可能被 clearTopic 清除
    if (!list) {
      throw new Error(`临时话题已被清除: ${topicId}`);
    }
    list.push(message);
    return message;
  }

  // info 清空所有话题（静态方法 - 仅供测试使用）
  static __clearAllForTests(): void {
    TemporaryChatBackend.topics.clear();
  }

  // info ============ 实例方法（持久化后端适配） ============

  // info 后端类型标识（与 cherry-studio PersistenceBackend.kind 对齐）
  readonly kind = 'temp';

  // info 追加消息（实例方法 - 委托给静态方法）
  appendMessage(input: AppendMessageInput): TemporaryMessage {
    return TemporaryChatBackend.appendMessage(this.topicId, input);
  }

  // info 获取消息列表（实例方法）
  getMessages(): TemporaryMessage[] {
    return TemporaryChatBackend.getMessages(this.topicId);
  }

  // info 清除话题（实例方法）
  clearTopic(): void {
    TemporaryChatBackend.clearTopic(this.topicId);
  }

  // info 判断话题是否存在（实例方法）
  hasTopic(): boolean {
    return TemporaryChatBackend.hasTopic(this.topicId);
  }

  // info 持久化 assistant 消息 - 将流终态消息追加到内存
  // info 与 cherry-studio TemporaryChatBackend.persistAssistant 对齐
  // info 单一入口处理 success/paused/error 三种终态
  persistAssistant(input: PersistAssistantInput): void {
    const { finalMessage, status, modelId } = input;
    // info 映射终态状态：success->complete / paused->aborted / error->error
    const messageStatus: MessageStatus =
      status === 'success' ? 'complete' : status === 'paused' ? 'aborted' : 'error';

    TemporaryChatBackend.appendMessage(this.topicId, {
      role: 'assistant',
      content: finalMessage?.content ?? '',
      parts: finalMessage?.parts,
      status: messageStatus,
      modelId: modelId ?? this.modelId,
    });
  }

  // info 生成唯一 ID（时间戳 + UUID，与 MemoryBackend 风格一致）
  private static generateId(): string {
    return `${Date.now()}-${uuidV4()}`;
  }
}
