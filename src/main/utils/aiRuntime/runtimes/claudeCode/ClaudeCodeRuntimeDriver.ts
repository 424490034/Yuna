// info Claude Agent SDK 运行时驱动
// info 核心运行时，驱动 SDK query() 异步迭代器
// info 管理连接生命周期：connect() / runQueryLoop() / disconnect()

import {
  query,
  type Options,
  type Query,
} from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';
import {
  ClaudeCodeStreamAdapter,
  type ChunkCallback,
} from './ClaudeCodeStreamAdapter';
import { toolApprovalRegistry } from './ToolApprovalRegistry';
import type { UIMessageChunk } from 'ai';

const logger = aiLogger;

// info 运行时状态
export type RuntimeState =
  'idle' | 'connected' | 'streaming' | 'disconnected' | 'error';

// info 运行时驱动选项
export interface RuntimeDriverOptions {
  // info 会话 ID，用于日志追踪
  sessionId: string;
  // info 流式块回调
  onChunk: ChunkCallback;
  // info 完成回调
  onDone?: () => void;
  // info 错误回调
  onError?: (error: Error) => void;
}

// info 运行时事件
export interface RuntimeEvent {
  type: 'state-change' | 'chunk' | 'done' | 'error';
  data?: unknown;
}

// info Claude Agent SDK 运行时驱动类
export class ClaudeCodeRuntimeDriver {
  private readonly options: RuntimeDriverOptions;
  private readonly streamAdapter: ClaudeCodeStreamAdapter;
  private queryInstance: Query | null = null;
  private state: RuntimeState = 'idle';
  private abortController: AbortController | null = null;
  private sessionId: string;

  constructor(options: RuntimeDriverOptions) {
    this.options = options;
    this.sessionId = options.sessionId;
    this.streamAdapter = new ClaudeCodeStreamAdapter({
      sessionId: options.sessionId,
    });
  }

  // info 获取当前状态
  getState(): RuntimeState {
    return this.state;
  }

  // info 获取会话 ID
  getSessionId(): string {
    return this.sessionId;
  }

  // info 连接：创建 SDK query 实例
  // info 调用 SDK 的 query() 函数创建异步迭代器
  async connect(sdkOptions: Options): Promise<void> {
    if (this.state === 'connected' || this.state === 'streaming') {
      logger.warn('[ClaudeCodeRuntimeDriver] 已在连接状态，跳过重复连接');
      return;
    }

    this.setState('connected');

    try {
      const prompt = this.buildPrompt(sdkOptions);

      logger.info('[ClaudeCodeRuntimeDriver] 正在连接 Claude Agent SDK', {
        sessionId: this.sessionId,
        cwd: sdkOptions.cwd,
        model: sdkOptions.model,
      });

      // info 调用 SDK query() 创建异步迭代器
      this.queryInstance = query({
        prompt,
        options: sdkOptions,
      });

      logger.info('[ClaudeCodeRuntimeDriver] 连接成功', {
        sessionId: this.sessionId,
      });
    } catch (error) {
      this.setState('error');
      logger.error('[ClaudeCodeRuntimeDriver] 连接失败', {
        sessionId: this.sessionId,
        error,
      });
      throw error;
    }
  }

  // info 运行查询循环：异步迭代 query() 结果
  // info 处理 SDK 消息并通过 onChunk 回调分发
  async runQueryLoop(): Promise<void> {
    if (!this.queryInstance) {
      throw new Error('未连接，请先调用 connect()');
    }

    if (this.state !== 'connected') {
      throw new Error(`当前状态不允许运行查询: ${this.state}`);
    }

    this.setState('streaming');

    try {
      for await (const message of this.queryInstance) {
        // info 通过流式适配器转换消息并分发
        this.streamAdapter.processMessage(message, (chunk: UIMessageChunk) => {
          this.options.onChunk(chunk);
        });

        // info 检查是否收到 result 消息（表示查询结束）
        if (message.type === 'result') {
          logger.info('[ClaudeCodeRuntimeDriver] 查询结束', {
            sessionId: this.sessionId,
            subtype: message.subtype,
          });
          break;
        }
      }

      // info 正常完成
      this.setState('idle');
      if (this.options.onDone) {
        this.options.onDone();
      }
    } catch (error) {
      this.setState('error');
      logger.error('[ClaudeCodeRuntimeDriver] 查询循环异常', {
        sessionId: this.sessionId,
        error,
      });

      if (this.options.onError) {
        this.options.onError(
          error instanceof Error ? error : new Error(String(error)),
        );
      }
    }
  }

  // info 断开连接：清理资源
  async disconnect(): Promise<void> {
    logger.info('[ClaudeCodeRuntimeDriver] 正在断开连接', {
      sessionId: this.sessionId,
    });

    // info 中止查询
    this.abortQuery();

    // info 清理流适配器
    this.streamAdapter.reset();

    // info 清理挂起的审批
    toolApprovalRegistry.abort(this.sessionId, 'driver-disconnected');

    this.queryInstance = null;
    this.setState('disconnected');

    logger.info('[ClaudeCodeRuntimeDriver] 已断开连接', {
      sessionId: this.sessionId,
    });
  }

  // info 热更新权限模式
  // info 在运行时修改权限策略，无需重新连接
  async reconcile(permissionMode: string): Promise<void> {
    if (!this.queryInstance) {
      logger.warn('[ClaudeCodeRuntimeDriver] 未连接，跳过 reconcile');
      return;
    }

    try {
      // info 通过 Query 的 setPermissionMode 方法更新权限模式
      await this.queryInstance.setPermissionMode(
        permissionMode as Parameters<Query['setPermissionMode']>[0],
      );
      logger.info('[ClaudeCodeRuntimeDriver] 权限模式已更新', {
        sessionId: this.sessionId,
        permissionMode,
      });
    } catch (error) {
      logger.error('[ClaudeCodeRuntimeDriver] 更新权限模式失败', {
        sessionId: this.sessionId,
        permissionMode,
        error,
      });
    }
  }

  // info 预热查询机制
  // info 预先创建一个查询实例，减少首次查询的等待时间
  async warmQuery(sdkOptions: Options): Promise<void> {
    if (this.state === 'connected' || this.state === 'streaming') {
      logger.info('[ClaudeCodeRuntimeDriver] 已有活跃连接，跳过预热');
      return;
    }

    try {
      logger.info('[ClaudeCodeRuntimeDriver] 正在预热查询', {
        sessionId: this.sessionId,
      });

      // info 创建预连接
      await this.connect(sdkOptions);

      logger.info('[ClaudeCodeRuntimeDriver] 预热完成', {
        sessionId: this.sessionId,
      });
    } catch (error) {
      logger.warn('[ClaudeCodeRuntimeDriver] 预热失败，将在实际查询时重试', {
        sessionId: this.sessionId,
        error,
      });
      this.setState('idle');
    }
  }

  // info 中止当前查询
  abortQuery(): void {
    if (this.queryInstance) {
      try {
        this.queryInstance.return?.();
      } catch {
        // info 忽略中止异常
      }
    }

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  // info 设置状态
  private setState(newState: RuntimeState): void {
    const oldState = this.state;
    this.state = newState;
    logger.info('[ClaudeCodeRuntimeDriver] 状态变更', {
      sessionId: this.sessionId,
      oldState,
      newState,
    });
  }

  // info 从 SDK Options 提取提示词字符串
  // info SDK Options.systemPrompt 可能为 string | string[] | { type: 'preset'; ... }
  // info 提取其中的字符串表示
  private buildPrompt(sdkOptions: Options): string {
    const sp = sdkOptions.systemPrompt;
    if (!sp) {
      return '请开始 Plan 模式分析';
    }
    if (typeof sp === 'string') {
      return sp;
    }
    if (Array.isArray(sp)) {
      return sp.join('\n');
    }
    // info { type: 'preset', preset: 'claude_code', append?: string }
    return (sp as { append?: string }).append ?? '请开始 Plan 模式分析';
  }
}
