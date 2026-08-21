// info Claude Code Agent 入口
// info 对外暴露 streamChat() 接口，适配 SystemAiAgent 调用约定
// info 内部组合：settingsBuilder → ClaudeCodeRuntimeDriver → ClaudeCodeStreamAdapter
// info 支持会话复用和 resume token 恢复

import type { UIMessageChunk } from 'ai';
import { aiLogger } from '../../../logger';
import {
  buildClaudeCodeSessionSettings,
  type SessionSettingsParams,
} from './settingsBuilder';
import {
  createClaudeCodeQueryOptions,
  type StreamEventCallbacks,
} from './queryOptions';
import { ClaudeCodeRuntimeDriver } from './ClaudeCodeRuntimeDriver';

const logger = aiLogger;

// info Claude Code Agent 会话状态
export type ClaudeCodeSessionState =
  'idle' | 'active' | 'connected' | 'disconnected';

// info Claude Code Agent 流式对话参数
export interface ClaudeCodeChatParams {
  // info 用户消息
  userMessage: string;
  // info 系统提示词（可选，用于覆盖默认 Plan 模式提示词）
  systemPrompt?: string;
  // info 会话设置参数
  sessionSettings: Omit<SessionSettingsParams, 'systemPrompt'>;
  // info 请求级配置覆盖
  override?: {
    // info 模型标识
    model?: string;
    // info API Base URL
    baseUrl?: string;
    // info API Key
    apiKey?: string;
    // info 最大轮次
    maxTurns?: number;
  };
  // info 中止信号
  abortSignal?: AbortSignal;
  // info 是否重用现有会话（true 时复用上次连接的 resume token）
  reuseSession?: boolean;
}

// info Claude Code Agent 流式对话结果
export interface ClaudeCodeChatResult {
  // info 流式结果
  streamResult: ReadableStream<UIMessageChunk>;
  // info 收集结果（等待流完成并返回完整结果）
  collectResult: () => Promise<{
    text: string;
    finishReason: string;
  }>;
  // info 当前会话 ID（用于后续请求复用）
  sessionId: string;
  // info resume token（用于后续请求恢复会话上下文）
  resumeToken?: string;
}

// info 会话条目（管理复用会话的驱动和状态）
interface SessionEntry {
  driver: ClaudeCodeRuntimeDriver;
  // info 最近一次 resume token
  resumeToken?: string;
  // info 最近一次活动的毫秒时间戳
  lastActiveAt: number;
}

// info 全局会话复用池
// info sessionId → SessionEntry
const sessionPool = new Map<string, SessionEntry>();

// info 默认会话空闲超时（5 分钟）
const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

// info 清理过期会话（定期清理空闲超时的会话）
function sweepExpiredSessions(): void {
  const now = Date.now();
  for (const [sessionId, entry] of sessionPool.entries()) {
    if (now - entry.lastActiveAt > DEFAULT_SESSION_IDLE_TIMEOUT_MS) {
      logger.info('[ClaudeCodeAgent] 清理过期会话', { sessionId });
      entry.driver.disconnect().catch(() => {});
      sessionPool.delete(sessionId);
    }
  }
}

// info 定期清理：每 60 秒执行一次（unref 以确保不阻止进程退出）
const sweepInterval = setInterval(sweepExpiredSessions, 60 * 1000);
sweepInterval.unref();

// info Claude Code Agent 类
// info 管理 Claude Code SDK 会话的生命周期和流式对话
// info 支持会话复用：同一 sessionId 可多次调用 streamChat 共享连接
export class ClaudeCodeAgent {
  private driver: ClaudeCodeRuntimeDriver | null = null;
  private sessionId: string;
  private currentResumeToken: string | undefined;
  private state: ClaudeCodeSessionState = 'idle';

  constructor(sessionId?: string) {
    this.sessionId =
      sessionId ??
      `claude_code_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // info 流式对话
  // info 接收 { userMessage, systemPrompt, sessionSettings, override, abortSignal, reuseSession } 参数
  // info 返回 { streamResult, collectResult, sessionId, resumeToken }
  async streamChat(
    params: ClaudeCodeChatParams,
  ): Promise<ClaudeCodeChatResult> {
    const {
      userMessage,
      systemPrompt,
      sessionSettings,
      override,
      abortSignal,
      reuseSession,
    } = params;

    // info 1. 检查是否可复用现有会话
    // info 修复：复用前校验底层 driver 真实状态，仅 streaming/connected 可复用，
    // info 否则（idle/disconnected/error，如清理过期会话后）回退新建连接，避免 sendToExistingSession 静默挂起
    if (reuseSession && this.driver && this.state === 'connected') {
      const driverState = this.driver.getState();
      if (driverState === 'streaming' || driverState === 'connected') {
        logger.info('[ClaudeCodeAgent] 复用现有会话', {
          sessionId: this.sessionId,
        });
        // info 直接发送消息到现有连接
        return this.sendToExistingSession(userMessage, abortSignal);
      }
      // info 驱动已失效，丢弃并回退新建连接
      logger.warn('[ClaudeCodeAgent] 现有驱动不可复用，回退新建连接', {
        sessionId: this.sessionId,
        state: driverState,
      });
      this.driver = null;
      this.currentResumeToken = undefined;
      this.state = 'idle';
    }

    // info 2. 检查会话池中是否有可用驱动
    const poolEntry = sessionPool.get(this.sessionId);
    if (reuseSession && poolEntry) {
      const poolState = poolEntry.driver.getState();
      if (poolState === 'streaming' || poolState === 'connected') {
        this.driver = poolEntry.driver;
        this.currentResumeToken = poolEntry.resumeToken;
        this.state = 'connected';
        logger.info('[ClaudeCodeAgent] 从会话池恢复驱动', {
          sessionId: this.sessionId,
          hasResumeToken: !!this.currentResumeToken,
        });
        return this.sendToExistingSession(userMessage, abortSignal);
      }
      // info 池中驱动已失效，移除并回退新建连接
      logger.warn('[ClaudeCodeAgent] 会话池驱动不可复用，回退新建连接', {
        sessionId: this.sessionId,
        state: poolState,
      });
      sessionPool.delete(this.sessionId);
    }

    // info 3. 构建会话设置
    // info 直接使用 sessionSettings 中已构建好的 routeFacts（调用方已传入正确 protocol）
    // info 避免重新推导导致 protocol 参数丢失
    const routeFacts = sessionSettings.routeFacts;

    const settings = await buildClaudeCodeSessionSettings({
      ...sessionSettings,
      routeFacts,
      systemPrompt,
    });

    // info 4. 创建流式结果通道
    const { readable, writable } = new TransformStream<UIMessageChunk>();
    const writer = writable.getWriter();
    const collectedChunks: UIMessageChunk[] = [];
    let resumeToken: string | undefined;

    // info 5. 初始化或重用运行时驱动
    const callbacks: StreamEventCallbacks = {
      onChunk: (chunk: UIMessageChunk) => {
        collectedChunks.push(chunk);
        writer.write(chunk).catch((err) => {
          logger.warn('[ClaudeCodeAgent] 写入流失败', { error: err });
        });
      },
      onDone: () => {
        writer.close().catch((err) => {
          logger.warn('[ClaudeCodeAgent] 关闭流失败', { error: err });
        });
      },
      onError: (error: Error) => {
        writer.close().catch(() => {
          // 忽略关闭异常
        });
        logger.error('[ClaudeCodeAgent] 流式对话错误', { error });
      },
    };

    // info 检查是否已有驱动（reuseSession 但未在池中找到）
    if (!this.driver) {
      this.driver = new ClaudeCodeRuntimeDriver({
        sessionId: this.sessionId,
        onChunk: callbacks.onChunk!,
        onDone: callbacks.onDone,
        onError: callbacks.onError,
        abortSignal,
      });
    } else {
      // info 更新已有驱动的回调
      this.driver.updateCallbacks({
        onChunk: callbacks.onChunk!,
        onDone: callbacks.onDone,
        onError: callbacks.onError,
      });
    }

    // info 6. 构建 SDK Query Options（含 resume token）
    const sdkOptions = createClaudeCodeQueryOptions({
      prompt: userMessage,
      sessionSettings: settings,
      callbacks,
      abortSignal,
      maxTurns: override?.maxTurns,
      resume: this.currentResumeToken,
    });

    // info 7. 启动异步查询（不阻塞）
    this.state = 'active';
    this.runDriverLoop(sdkOptions, userMessage)
      .then(() => {
        // info 驱动循环完成后更新状态
        this.state = 'connected';
        // info 尝试从驱动获取 resume token
        resumeToken = this.driver?.getResumeToken();
        if (resumeToken) {
          this.currentResumeToken = resumeToken;
          // info 更新会话池
          sessionPool.set(this.sessionId, {
            driver: this.driver!,
            resumeToken,
            lastActiveAt: Date.now(),
          });
        }
      })
      .catch((error) => {
        logger.error('[ClaudeCodeAgent] 驱动循环异常', { error });
        this.state = 'disconnected';
        callbacks.onError?.(
          error instanceof Error ? error : new Error(String(error)),
        );
      });

    // info 8. 返回流式结果和收集函数
    return {
      streamResult: readable,
      collectResult: async () => {
        await readable
          .pipeTo(
            new WritableStream({
              write() {
                // 消费所有块
              },
            }),
          )
          .catch(() => {
            // 流可能已关闭
          });

        let text = '';
        let finishReason = 'stop';

        for (const chunk of collectedChunks) {
          if (chunk.type === 'text-delta') {
            text += (chunk as { delta: string }).delta;
          } else if (chunk.type === 'error') {
            finishReason = 'error';
          } else if (chunk.type === 'finish') {
            finishReason =
              (chunk as { finishReason?: string }).finishReason ?? 'stop';
          }
        }

        return { text, finishReason };
      },
      sessionId: this.sessionId,
      resumeToken: this.currentResumeToken,
    };
  }

  // info 发送消息到现有会话
  private async sendToExistingSession(
    userMessage: string,
    _abortSignal?: AbortSignal,
  ): Promise<ClaudeCodeChatResult> {
    const { readable, writable } = new TransformStream<UIMessageChunk>();
    const writer = writable.getWriter();
    const collectedChunks: UIMessageChunk[] = [];

    const callbacks = {
      onChunk: (chunk: UIMessageChunk) => {
        collectedChunks.push(chunk);
        writer.write(chunk).catch(() => {});
      },
      onDone: () => {
        writer.close().catch(() => {});
      },
      onError: (error: Error) => {
        writer.close().catch(() => {});
        logger.error('[ClaudeCodeAgent] 复用会话错误', { error });
      },
    };

    // info 更新驱动回调
    this.driver!.updateCallbacks({
      onChunk: callbacks.onChunk,
      onDone: callbacks.onDone,
      onError: callbacks.onError,
    });

    // info 通过 redirect 发送消息到运行中的连接
    const sent = this.driver!.redirect({
      message: userMessage,
      systemReminder: false,
    });

    if (!sent) {
      // info redirect 失败，通过 send 发送
      await this.driver!.send({
        message: userMessage,
        systemReminder: false,
      });
    }

    // info 修复：发送后校验驱动是否真正进入可发送状态，
    // info 若仍不可用（状态竞争/连接已断），主动终止流，避免 SSE 静默挂起
    const stateAfterSend = this.driver!.getState();
    if (stateAfterSend !== 'streaming' && stateAfterSend !== 'connected') {
      logger.error(
        '[ClaudeCodeAgent] 复用会话发送未生效（驱动状态不可用），主动终止流',
        { sessionId: this.sessionId, state: stateAfterSend },
      );
      writer.close().catch(() => {});
    }

    // info 如果是首次复用，需要启动驱动循环
    // info 驱动已运行，只需等待流完成

    return {
      streamResult: readable,
      collectResult: async () => {
        await readable
          .pipeTo(new WritableStream({ write() {} }))
          .catch(() => {});
        let text = '';
        for (const chunk of collectedChunks) {
          if (chunk.type === 'text-delta') {
            text += (chunk as { delta: string }).delta;
          }
        }
        return { text, finishReason: 'stop' };
      },
      sessionId: this.sessionId,
      resumeToken: this.currentResumeToken,
    };
  }

  // info 后台运行驱动循环
  private async runDriverLoop(
    sdkOptions: Parameters<ClaudeCodeRuntimeDriver['connect']>[0],
    userMessage?: string,
  ): Promise<void> {
    try {
      await this.driver!.connect(sdkOptions);

      // info 将初始用户消息推送到 SDK 输入队列（sdkInputQueue），让 SDK query() 开始消费
      if (userMessage) {
        await this.driver!.send({
          message: userMessage,
          systemReminder: false,
        });
      }

      await this.driver!.runQueryLoop();
    } catch (error) {
      logger.error('[ClaudeCodeAgent] 驱动循环失败', { error });
      throw error;
    }
  }

  // info 断开连接
  async disconnect(): Promise<void> {
    if (this.driver) {
      await this.driver.disconnect();
      this.driver = null;
    }
    this.state = 'disconnected';
    this.currentResumeToken = undefined;
    // info 从会话池中移除
    sessionPool.delete(this.sessionId);
  }

  // info 热更新权限模式
  async reconcile(
    permissionMode: string,
    options?: {
      toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): Promise<void> {
    if (this.driver) {
      await this.driver.reconcile(permissionMode, options);
    }
  }

  // info 获取会话 ID
  getSessionId(): string {
    return this.sessionId;
  }

  // info 获取会话状态
  getState(): ClaudeCodeSessionState {
    return this.state;
  }

  // info 获取当前 resume token
  getResumeToken(): string | undefined {
    return this.currentResumeToken;
  }
}
