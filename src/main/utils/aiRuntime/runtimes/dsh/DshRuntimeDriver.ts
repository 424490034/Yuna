// info DSH 运行时驱动适配器
// info 将 DshRuntimeConnection 适配为运行时中立的 AgentSessionRuntimeDriver 接口
// info 由 AgentSessionRuntimeService 通过 registry 获取，消除硬编码依赖

import {
  resolveAIAssistantRuntimeConfig,
  resolveRuntimeConfigForAccount,
} from '../../core/resolveAIAssistantRuntimeConfig';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { aiLogger } from '../../../logger';
import type { AgentRuntimeUserInput } from '../claudeCode/types';
import type {
  AgentRuntimeConnectContext,
  AgentRuntimeDriverInstance,
  AgentRuntimeDriverInstanceOptions,
  AgentRuntimeReconcileResult,
  AgentSessionRuntimeDriver,
} from '../types';
import { DshRuntimeConnection, type DshRuntimeConnectionInput } from './DshRuntimeConnection';
import { buildDshProviderInjection } from './modelInjection';

// info 驱动类型标识（主键）
export const DSH_RUNTIME_TYPE = 'dsh';

// info 日志实例
const logger = aiLogger;

// info 驱动实例包装（持有 DshRuntimeConnection 并桥接服务层回调）
class DshDriverInstance implements AgentRuntimeDriverInstance {
  // info 连接实例（connect 后可用）
  private connection?: DshRuntimeConnection;

  // info 建立连接（options 为 buildConnectOptions 产出的 DshRuntimeConnectionInput）
  async connect(options: unknown): Promise<void> {
    const base = options as Omit<DshRuntimeConnectionInput, 'emit' | 'getInteractionState'>;
    this.connection = new DshRuntimeConnection({
      ...base,
      emit: this.emit,
      getInteractionState: () => ({ userResponse: 'stream' }),
    });
    await this.connection.start();
  }

  // info 事件转发目标（构造期绑定服务层回调）
  private emit = {
    // info 推送流式 chunk
    emitChunk: (chunk: import('ai').UIMessageChunk): void => {
      this.onChunk?.(chunk);
    },
    // info 推送运行时事件
    emitEvent: (event: Parameters<NonNullable<AgentRuntimeDriverInstanceOptions['onEvent']>>[0]): void => {
      this.onEvent?.(event);
    },
    // info 推送错误
    emitError: (error: Error): void => {
      this.onError?.(error);
    },
  };

  // info 服务层回调（由 createInstance 注入）
  private onChunk?: AgentRuntimeDriverInstanceOptions['onChunk'];
  private onEvent?: AgentRuntimeDriverInstanceOptions['onEvent'];
  private onError?: AgentRuntimeDriverInstanceOptions['onError'];

  // info 绑定服务层回调（构造后立即调用）
  bindCallbacks(options: AgentRuntimeDriverInstanceOptions): void {
    this.onChunk = options.onChunk;
    this.onEvent = options.onEvent;
    this.onError = options.onError;
  }

  // info 发送用户消息
  async send(input: AgentRuntimeUserInput): Promise<void> {
    const conn = this.assertConnection();
    await conn.send(input.message, input.systemReminder === true);
  }

  // info DSH 无独立查询循环（send 即触发一轮交互），直接返回
  async runQueryLoop(): Promise<void> {
    // info no-op：dsh 由 session/prompt 驱动，事件经通知泵推送
  }

  // info 中途转向注入（steer）— dsh 支持轮次中间以 system-reminder 形式注入
  redirect(input: AgentRuntimeUserInput): boolean {
    if (!this.connection) return false;
    // info 含非纯文本部件时拒绝注入（dsh steer 仅支持文本）
    if (input.parts?.some((part) => part.type !== 'text')) return false;
    void this.connection.send(input.message, true).catch((error) => {
      logger.error('[dsh] steer 注入失败', String(error));
      this.onError?.(error instanceof Error ? error : new Error(String(error)));
    });
    return true;
  }

  // info 热更新协调（权限模式 / 禁用工具）
  async reconcile(
    permissionMode: string,
    options?: { disabledTools?: string[]; sdkOptions?: Record<string, unknown> },
  ): Promise<AgentRuntimeReconcileResult> {
    const conn = this.assertConnection();
    return conn.reconcile({
      permissionMode,
      ...(options?.disabledTools ? { disabledTools: options.disabledTools } : {}),
    });
  }

  // info 断开连接并释放资源
  async disconnect(): Promise<void> {
    if (!this.connection) return;
    await this.connection.close();
    this.connection = undefined;
  }

  // info 查询上下文使用情况
  async getContextUsage(): Promise<Record<string, unknown> | null> {
    return this.connection?.getContextUsage() ?? null;
  }

  // info 查询支持的 slash 命令列表
  async getSupportedCommands(): Promise<string[] | null> {
    return this.connection ? await this.connection.getSupportedCommands() : null;
  }

  // info 断言连接已建立
  private assertConnection(): DshRuntimeConnection {
    if (!this.connection) {
      throw new Error('[dsh] 驱动实例尚未建立连接，请先调用 connect');
    }
    return this.connection;
  }
}

/**
 * 解析可选插件启停表（官方 specifier 条目 + 用户受信 dsh 插件在连接层合并）
 * 动态 import 隔离 electron 依赖；失败降级空列表
 */
async function resolveOptionalPlugins(): Promise<
  Array<{ id: string; specifier?: import('@yuan-platform/dsh-bridge').DshRuntimeEntrySpecifier; fileUrl?: string; config?: Record<string, unknown> }>
> {
  try {
    const { getEnabledDshOptionalPluginEntries } = await import('./dshOptionalPlugins');
    return await getEnabledDshOptionalPluginEntries();
  } catch (error) {
    logger.warn('[dsh] 可选官方插件启停表读取失败', String(error));
    return [];
  }
}

// info DSH 驱动适配器
export class DshRuntimeDriver implements AgentSessionRuntimeDriver {
  readonly type = DSH_RUNTIME_TYPE;
  // info 兼容历史命名
  readonly aliases = ['deepseek-harness', 'dsh-agent'] as const;

  // info 创建驱动实例（每个活跃连接一个）
  createInstance(
    options: AgentRuntimeDriverInstanceOptions,
  ): AgentRuntimeDriverInstance {
    const instance = new DshDriverInstance();
    instance.bindCallbacks(options);
    return instance;
  }

  // info 构建连接选项（解析 provider 配置 → dsh 注入快照）
  async buildConnectOptions(
    context: AgentRuntimeConnectContext,
  ): Promise<{ options: DshRuntimeConnectionInput }> {
    // info 优先按 modelId 精确解析账户，未命中时回退全局默认配置
    let config: AIAssistantRuntimeConfig | null = null;
    if (context.modelId) {
      config = await resolveRuntimeConfigForAccount(context.modelId);
    }
    if (!config) {
      config = await resolveAIAssistantRuntimeConfig();
    }
    // info 构建注入快照（不支持/缺密钥/缺窗口时抛出明确错误）
    const injection = buildDshProviderInjection(config);

    return {
      options: {
        sessionId: context.sessionId,
        agentId: context.agentId,
        workspacePath: context.cwd,
        injection,
        permissionMode: context.permissionMode,
        // info 插件贡献技能目录在前（yuna 插件市场），宿主技能目录在后
        ...(context.pluginSkillDirs?.length || context.skills?.length
          ? { skillDirs: [...(context.pluginSkillDirs ?? []), ...(context.skills ?? [])] }
          : {}),
        // info 可选官方插件启停表（userData 持久化；失败降级空列表）
        extraPlugins: await resolveOptionalPlugins(),
        ...(context.mcpConfigs.length ? { mcpConfigs: context.mcpConfigs } : {}),
        ...(context.resumeToken ? { resumeToken: context.resumeToken } : {}),
        // info emit 与 getInteractionState 由 DshDriverInstance.connect 注入
        emit: undefined as unknown as DshRuntimeConnectionInput['emit'],
        getInteractionState: () => ({ userResponse: 'stream' }),
      },
    };
  }
}
