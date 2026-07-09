import { getGatewayManager } from '../../../openclaw/instance';
import { listAgentsSnapshot } from '../../../../../openclaw/utils/agent-config';
import { ConfigService } from './configService';
import { EmotionDetector } from './emotionDetector';
import mainWindowHolder from '../../../../mainWindow';

/** 精灵球状态信息 */
export interface PetStatus {
  /** Gateway 是否连接 */
  connected: boolean;
  /** 绑定的 Agent ID */
  agentId: string;
  /** Agent 名称 */
  agentName: string;
  /** Agent 是否可用 */
  agentAvailable: boolean;
}

/** 聊天服务 - 单例模式，负责与 Gateway 通信进行消息收发和会话管理 */
export class ChatService {
  /** 单例实例 */
  private static instance: ChatService;

  /** 私有构造函数，禁止外部实例化 */
  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): ChatService {
    if (!ChatService.instance) {
      ChatService.instance = new ChatService();
    }
    return ChatService.instance;
  }

  /** 获取指定 Agent 的 sessionKey */
  private async getAgentSessionKey(agentId: string): Promise<string | null> {
    /** 从 listAgentsSnapshot 获取 agents 快照 */
    const snapshot = await listAgentsSnapshot();
    /** 查找 id 匹配的 agent */
    const agent = snapshot.agents.find((item) => item.id === agentId);
    /** 返回 agent 的 mainSessionKey，未找到则返回 null */
    return agent?.mainSessionKey ?? null;
  }

  /** 获取有效的 agentId（如果配置为空则使用 defaultAgentId） */
  private async getEffectiveAgentId(): Promise<string | null> {
    /** 读取 ConfigService 中配置的 agentId */
    const configAgentId = ConfigService.getInstance().getConfig().agentId;
    if (configAgentId) {
      return configAgentId;
    }
    /** 配置为空时，从 listAgentsSnapshot 获取 defaultAgentId */
    const snapshot = await listAgentsSnapshot();
    return snapshot.defaultAgentId ?? null;
  }

  /** 发送消息 */
  async sendMessage(content: string): Promise<{ success: boolean; result?: unknown; error?: string }> {
    try {
      /** 推送思考中状态到渲染进程 */
      this.sendStatusToRenderer('thinking');

      /** 获取 GatewayManager 实例 */
      const manager = getGatewayManager();
      /** 检查 Gateway 是否已连接 */
      if (!manager.isConnected()) {
        this.sendStatusToRenderer('error', 'Gateway 未连接');
        return { success: false, error: 'Gateway 未连接' };
      }

      /** 获取有效的 agentId */
      const agentId = await this.getEffectiveAgentId();
      if (!agentId) {
        this.sendStatusToRenderer('error', '未找到有效的 Agent');
        return { success: false, error: '未找到有效的 Agent' };
      }

      /** 获取 agent 对应的 sessionKey */
      const sessionKey = await this.getAgentSessionKey(agentId);
      if (!sessionKey) {
        this.sendStatusToRenderer('error', `未找到 Agent "${agentId}" 的 sessionKey`);
        return { success: false, error: `未找到 Agent "${agentId}" 的 sessionKey` };
      }

      /** 通过 RPC 调用 chat.send 发送消息 */
      const result = await manager.rpc('chat.send', {
        sessionKey,
        message: content,
        deliver: false,
      });

      /** 提取回复内容和情绪 */
      const replyContent = this.extractReplyContent(result);
      /** 优先从 RPC 结果提取情绪，兜底使用 EmotionDetector 基于内容检测 */
      const replyEmotion = this.extractReplyEmotion(result) || EmotionDetector.detect(replyContent);
      /** 获取精灵名称配置 */
      const config = ConfigService.getInstance().getConfig();

      /** 通过 IPC 推送 AI 回复到渲染进程 */
      const mainWindow = mainWindowHolder.getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('aikk-message', {
          type: 'agent-response',
          payload: {
            content: replyContent,
            emotion: replyEmotion,
            sender: config.petName || 'KK',
          },
        });

        /** 推送心情变化到渲染进程（精灵球动画） */
        const mood = this.emotionToMood(replyEmotion);
        const duration = this.getMoodDuration(replyEmotion);
        mainWindow.webContents.send('aikk-mood-change', {
          mood,
          duration,
        });
      }

      /** 推送成功状态到渲染进程 */
      this.sendStatusToRenderer('success');

      return { success: true, result };
    } catch (error) {
      /** 统一错误处理 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      /** 推送错误状态到渲染进程 */
      this.sendStatusToRenderer('error', errorMessage);
      return { success: false, error: errorMessage };
    }
  }

  /** 获取聊天历史 */
  async getHistory(agentId?: string): Promise<{ success: boolean; history?: unknown; error?: string }> {
    try {
      /** 获取 GatewayManager 实例 */
      const manager = getGatewayManager();
      /** 检查 Gateway 是否已连接 */
      if (!manager.isConnected()) {
        return { success: false, error: 'Gateway 未连接' };
      }

      /** 使用传入的 agentId 或获取有效的 agentId */
      const effectiveAgentId = agentId ?? (await this.getEffectiveAgentId());
      if (!effectiveAgentId) {
        return { success: false, error: '未找到有效的 Agent' };
      }

      /** 获取 agent 对应的 sessionKey */
      const sessionKey = await this.getAgentSessionKey(effectiveAgentId);
      if (!sessionKey) {
        return { success: false, error: `未找到 Agent "${effectiveAgentId}" 的 sessionKey` };
      }

      /** 通过 RPC 调用 sessions.history 获取聊天历史 */
      const history = await manager.rpc('sessions.history', { sessionKey });

      return { success: true, history };
    } catch (error) {
      /** 统一错误处理 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMessage };
    }
  }

  /** 重置会话 */
  async resetSession(agentId?: string): Promise<{ success: boolean; error?: string }> {
    try {
      /** 获取 GatewayManager 实例 */
      const manager = getGatewayManager();
      /** 检查 Gateway 是否已连接 */
      if (!manager.isConnected()) {
        return { success: false, error: 'Gateway 未连接' };
      }

      /** 使用传入的 agentId 或获取有效的 agentId */
      const effectiveAgentId = agentId ?? (await this.getEffectiveAgentId());
      if (!effectiveAgentId) {
        return { success: false, error: '未找到有效的 Agent' };
      }

      /** 获取 agent 对应的 sessionKey */
      const sessionKey = await this.getAgentSessionKey(effectiveAgentId);
      if (!sessionKey) {
        return { success: false, error: `未找到 Agent "${effectiveAgentId}" 的 sessionKey` };
      }

      /** 通过 RPC 调用 sessions.patch 重置会话 */
      await manager.rpc('sessions.patch', { sessionKey, action: 'reset' });

      return { success: true };
    } catch (error) {
      /** 统一错误处理 */
      const errorMessage = error instanceof Error ? error.message : String(error);
      return { success: false, error: errorMessage };
    }
  }

  /** 获取精灵球状态 */
  async getPetStatus(): Promise<PetStatus> {
    /** 获取 GatewayManager 实例并检查连接状态 */
    const manager = getGatewayManager();
    const connected = manager.isConnected();

    /** 获取有效的 agentId */
    const agentId = (await this.getEffectiveAgentId()) ?? '';

    /** 从 listAgentsSnapshot 查找 agent 是否存在 */
    const snapshot = await listAgentsSnapshot();
    const agent = snapshot.agents.find((item) => item.id === agentId);

    /** 构建并返回 PetStatus */
    return {
      connected,
      agentId,
      agentName: agent?.name ?? '',
      agentAvailable: Boolean(agent),
    };
  }

  /** 推送状态变化到渲染进程 */
  private sendStatusToRenderer(status: string, description?: string): void {
    const mainWindow = mainWindowHolder.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('aikk-status-change', {
        status,
        description,
      });
    }
  }

  /** 从 RPC 返回结果中提取回复内容 */
  private extractReplyContent(result: unknown): string {
    if (typeof result === 'string') {
      return result;
    }
    if (result && typeof result === 'object') {
      /** 尝试从常见字段中提取内容 */
      const obj = result as Record<string, unknown>;
      if (typeof obj.content === 'string') {
        return obj.content;
      }
      if (typeof obj.text === 'string') {
        return obj.text;
      }
      if (typeof obj.message === 'string') {
        return obj.message;
      }
      if (typeof obj.reply === 'string') {
        return obj.reply;
      }
      /** 如果有 response 对象，递归提取 */
      if (obj.response && typeof obj.response === 'object') {
        return this.extractReplyContent(obj.response);
      }
      /** 兜底：JSON 序列化 */
      return JSON.stringify(result);
    }
    return '';
  }

  /** 从 RPC 返回结果中提取情绪信息 */
  private extractReplyEmotion(result: unknown): string | undefined {
    if (result && typeof result === 'object') {
      const obj = result as Record<string, unknown>;
      if (typeof obj.emotion === 'string') {
        return obj.emotion;
      }
      if (typeof obj.mood === 'string') {
        return obj.mood;
      }
      /** 如果有 response 对象，递归提取 */
      if (obj.response && typeof obj.response === 'object') {
        return this.extractReplyEmotion(obj.response);
      }
    }
    return undefined;
  }

  /** 情绪到精灵球心情的映射 */
  private emotionToMood(emotion: string): string {
    const map: Record<string, string> = {
      happy: 'happy',
      sad: 'sad',
      angry: 'angry',
      surprised: 'surprised',
      fearful: 'fearful',
      disgusted: 'angry',
      thinking: 'thinking',
      calm: 'calm',
    };
    return map[emotion] || 'happy';
  }

  /** 各情绪对应的心情恢复时间（毫秒） */
  private getMoodDuration(emotion: string): number {
    const map: Record<string, number> = {
      thinking: 8000,
      sad: 7000,
      fearful: 6000,
      angry: 5000,
      surprised: 4000,
      happy: 5000,
      calm: 5000,
    };
    return map[emotion] || 5000;
  }
}
