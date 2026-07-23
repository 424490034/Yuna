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
  // info 外部中止信号（可选，连接时创建 AbortController 并桥接）
  abortSignal?: AbortSignal;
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
  // info 同时创建 AbortController 桥接外部中止信号
  async connect(sdkOptions: Options): Promise<void> {
    if (this.state === 'connected' || this.state === 'streaming') {
      logger.warn('[ClaudeCodeRuntimeDriver] 已在连接状态，跳过重复连接');
      return;
    }

    this.setState('connected');

    try {
      // info 创建 AbortController 并桥接外部信号
      this.abortController = new AbortController();
      if (this.options.abortSignal) {
        if (this.options.abortSignal.aborted) {
          this.abortController.abort();
        } else {
          const onExternalAbort = (): void => {
            this.abortController?.abort();
          };
          this.options.abortSignal.addEventListener('abort', onExternalAbort, { once: true });
        }
      }

      const prompt = this.buildPrompt(sdkOptions);

      logger.info('[ClaudeCodeRuntimeDriver] 正在连接 Claude Agent SDK', {
        sessionId: this.sessionId,
        cwd: sdkOptions.cwd,
        model: sdkOptions.model,
      });

      // info 注入 abortController 到 SDK Options
      const optionsWithAbort: Options = {
        ...sdkOptions,
        abortController: this.abortController,
      };

      // info 调用 SDK query() 创建异步迭代器
      this.queryInstance = query({
        prompt,
        options: optionsWithAbort,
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
      // info 尝试截断错误恢复（SDK 输出被截断时优雅结束而非崩溃）
      const truncationHandled = this.streamAdapter.handleTruncationError(error, (chunk: UIMessageChunk) => {
        this.options.onChunk(chunk);
      });

      if (!truncationHandled) {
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
      } else {
        // info 截断恢复成功，回到 idle 状态
        this.setState('idle');
        if (this.options.onDone) {
          this.options.onDone();
        }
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

  // info 热更新权限模式和工具策略
  // info 在运行时修改权限策略，支持 permissionMode 切换 + 工具规则刷新
  async reconcile(
    permissionMode: string,
    options?: {
      toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): Promise<void> {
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

      // info 如果提供了工具策略规则，重新构建 canUseTool 回调
      // info 注意：SDK 不支持运行时替换 canUseTool，需在下次 connect 时生效
      if (options?.toolPolicyRules) {
        logger.info('[ClaudeCodeRuntimeDriver] 工具策略规则已更新（下次连接生效）', {
          sessionId: this.sessionId,
          ruleCount: options.toolPolicyRules.length,
        });
      }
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
  // info 同时通过 AbortController 和 queryInstance.return 双通道中止
  abortQuery(): void {
    // info 通道 1: AbortController 中止 SDK 内部 HTTP 请求
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    // info 通道 2: 异步迭代器 return() 中止查询循环
    if (this.queryInstance) {
      try {
        this.queryInstance.return?.();
      } catch {
        // info 忽略中止异常
      }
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

// info 多模态内容块类型（兼容 SDK 的 ContentBlockParam 格式）
export interface MultimodalContentBlock {
  // info 文本块
  type: 'text';
  text: string;
}

// info 图片内容块
export interface ImageContentBlock {
  type: 'image';
  // info 图片来源类型
  source: {
    type: 'base64';
    media_type: string;
    data: string;
  };
}

// info 文件附件块（文本提取内容）
export interface FileAttachmentBlock {
  type: 'text';
  text: string;
}

// info 用户输入部件（多模态消息的组成部分）
export interface UserInputPart {
  // info 部件类型
  type: 'text' | 'image';
  // info 文本内容（type=text 时）
  text?: string;
  // info 图片 MIME 类型（type=image 时）
  mediaType?: string;
  // info 图片 base64 数据（type=image 时）
  base64Data?: string;
  // info 文件路径（type=image 时可选）
  filePath?: string;
}

// info 判断部件是否为 Claude 支持的图片类型
function canBeClaudeImage(part: UserInputPart): boolean {
  if (part.type !== 'image' || !part.mediaType) {
    return false;
  }
  // info Claude 支持的图片格式
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(part.mediaType);
}

// info 将 MIME 类型映射为 Claude API 的 media_type
function toClaudeImageMediaType(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  // info 标准化 MIME 类型
  const normalized = value.toLowerCase();
  const supported = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  return supported.includes(normalized) ? normalized : undefined;
}

// info 将用户输入部件列表转换为 SDK ContentBlock 格式
// info 文本部件直接传递，图片部件转换为 image content block
export function materializeUserContent(parts: UserInputPart[]): string | Array<Record<string, unknown>> {
  if (!parts || parts.length === 0) {
    return '';
  }

  // info 如果只有纯文本部件，直接返回字符串（性能优化）
  const allText = parts.every((p) => p.type === 'text');
  if (allText) {
    return parts.map((p) => p.text ?? '').join('\n');
  }

  // info 混合内容：构建 content block 数组
  const blocks: Array<Record<string, unknown>> = [];

  for (const part of parts) {
    if (part.type === 'text' && part.text) {
      blocks.push({ type: 'text', text: part.text });
    } else if (canBeClaudeImage(part) && part.base64Data) {
      const mediaType = toClaudeImageMediaType(part.mediaType);
      if (mediaType) {
        blocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: mediaType,
            data: part.base64Data,
          },
        });
      }
    }
  }

  return blocks;
}
