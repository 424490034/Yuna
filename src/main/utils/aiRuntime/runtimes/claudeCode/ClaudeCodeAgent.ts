// info Claude Code Agent 入口
// info 对外暴露 streamChat() 接口，适配 SystemAiAgent 调用约定
// info 内部组合：settingsBuilder → ClaudeCodeRuntimeDriver → ClaudeCodeStreamAdapter

import type { UIMessageChunk } from 'ai';
import { aiLogger } from '../../../logger';
import { buildClaudeCodeSessionSettings, deriveRouteFacts, type SessionSettingsParams } from './settingsBuilder';
import { createClaudeCodeQueryOptions, type StreamEventCallbacks } from './queryOptions';
import { ClaudeCodeRuntimeDriver } from './ClaudeCodeRuntimeDriver';

const logger = aiLogger;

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
}

// info Claude Code Agent 类
// info 管理 Claude Code SDK 会话的生命周期和流式对话
export class ClaudeCodeAgent {
  private driver: ClaudeCodeRuntimeDriver | null = null;
  private sessionId: string;

  constructor(sessionId?: string) {
    this.sessionId = sessionId ?? `claude_code_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // info 流式对话
  // info 接收 { messages, model, options } 参数，返回 AsyncIterable<UIMessageChunk>
  async streamChat(params: ClaudeCodeChatParams): Promise<ClaudeCodeChatResult> {
    const { userMessage, systemPrompt, sessionSettings, override, abortSignal } = params;

    // info 1. 构建会话设置
    const routeFacts = deriveRouteFacts({
      baseUrl: override?.baseUrl,
      apiKey: override?.apiKey,
      model: override?.model,
    });

    const settings = await buildClaudeCodeSessionSettings({
      ...sessionSettings,
      routeFacts,
      systemPrompt,
    });

    logger.info('[ClaudeCodeAgent] 会话设置已构建', {
      sessionId: this.sessionId,
      cwd: settings.cwd,
      model: settings.model ?? routeFacts.model,
      permissionMode: settings.permissionMode,
    });

    // info 2. 创建流式结果通道
    const { readable, writable } = new TransformStream<UIMessageChunk>();
    const writer = writable.getWriter();
    const collectedChunks: UIMessageChunk[] = [];

    // info 3. 初始化运行时驱动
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

    this.driver = new ClaudeCodeRuntimeDriver({
      sessionId: this.sessionId,
      onChunk: callbacks.onChunk!,
      onDone: callbacks.onDone,
      onError: callbacks.onError,
      abortSignal,
    });

    // info 4. 构建 SDK Query Options
    const sdkOptions = createClaudeCodeQueryOptions({
      prompt: userMessage,
      sessionSettings: settings,
      callbacks,
      abortSignal,
      maxTurns: override?.maxTurns,
    });

    // info 5. 启动异步查询（不阻塞）
    this.runDriverLoop(sdkOptions).catch((error) => {
      logger.error('[ClaudeCodeAgent] 驱动循环异常', { error });
      callbacks.onError?.(error instanceof Error ? error : new Error(String(error)));
    });

    // info 6. 返回流式结果和收集函数
    return {
      streamResult: readable,
      collectResult: async () => {
        // info 等待流完成
        await readable.pipeTo(new WritableStream({
          write() {
            // 消费所有块
          },
        })).catch(() => {
          // 流可能已关闭
        });

        // info 从收集的块中构建文本
        let text = '';
        let finishReason = 'stop';

        for (const chunk of collectedChunks) {
          if (chunk.type === 'text-delta') {
            text += (chunk as { delta: string }).delta;
          } else if (chunk.type === 'error') {
            finishReason = 'error';
          } else if (chunk.type === 'finish') {
            finishReason = (chunk as { finishReason?: string }).finishReason ?? 'stop';
          }
        }

        return { text, finishReason };
      },
    };
  }

  // info 后台运行驱动循环
  private async runDriverLoop(sdkOptions: Parameters<ClaudeCodeRuntimeDriver['connect']>[0]): Promise<void> {
    try {
      await this.driver!.connect(sdkOptions);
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
  }

  // info 热更新权限模式
  // info 支持运行时切换 permissionMode 和刷新工具策略规则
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
}