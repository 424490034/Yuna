/**
 * extRuntimeHost —— 扩展运行时新 API 的真实下游接线。
 *
 * 把 extRuntimeCore 的能力面接到下游真实链路：
 *   - startAsyncJob：注册到全局后台 job 管理器，结果按既有投递通道以 follow-up 回到会话；
 *   - startAgent：注册到 ide/chat 子代理登记表（列表展示）与进程级 agent 注册表（agent://、IRC 可见）；
 *   - getContextBreakdown：读取线程真实上下文占用分解。
 *
 * 边界：下游 VS Code 扩展宿主在独立进程中运行，无法跨进程传递运行闭包；
 * 因此本文件面向“在主进程内运行的扩展（插件 ctx）”提供闭包级 API，
 * 渲染侧仅通过 RPC 暴露无闭包的 context breakdown 与能力查询子集。
 */
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import { buildThreadContextBreakdown } from '../chat/contextAttributionStore';
import { getIdeAsyncJobManager } from '../chat/ideAsyncJobs';
import {
  capExtensionJobResult,
  sanitizeExtensionJobText,
  type ExtAgentMessage,
  type ExtAgentRunContext,
  type ExtAgentSpec,
  type ExtAgentStarted,
  type ExtAsyncJobRunContext,
  type ExtContextBreakdown,
  type ExtRuntimeGuard,
} from './extRuntimeCore';
import type { ExtRuntimeGrant } from './extRuntimeApprovalCore';

/** 未识别插件作用域占位（与插件作用域层保持一致） */
const UNKNOWN_PLUGIN_ID = '(unknown)';

/** 宿主接线参数 */
export interface ExtRuntimeHostOptions {
  /** 解析当前扩展/插件 id（插件作用域） */
  resolveExtensionId(): string;
  /** 解析当前会话线程 id（无会话时返回 null） */
  resolveThreadId(): string | null;
}

/** 面向扩展运行时暴露的三个方法 */
export interface ExtRuntimeHostServices {
  /** 发起后台 job */
  startAsyncJob(
    label: string,
    run: (job: ExtAsyncJobRunContext) => Promise<string>,
    options?: { intent?: string },
  ): string;
  /** 把外部 agent 显示为子代理 */
  startAgent(
    spec: ExtAgentSpec,
    run: (agent: ExtAgentRunContext) => Promise<string>,
  ): Promise<ExtAgentStarted>;
  /** 读取 context breakdown */
  getContextBreakdown(): Promise<ExtContextBreakdown | undefined>;
}

/** 子代理登记桥（延迟加载，避免主进程启动期加载整块 chat 服务） */
type SubagentBridge = typeof import('../chat/ideChatService');

/** 缓存的子代理登记桥 */
let subagentBridge: SubagentBridge | null = null;

/** 获取子代理登记桥 */
async function getSubagentBridge(): Promise<SubagentBridge> {
  if (!subagentBridge) {
    subagentBridge = await import('../chat/ideChatService');
  }
  return subagentBridge;
}

/** 归一消息入参为数组 */
function toMessageList(messages: ExtAgentMessage | readonly ExtAgentMessage[]): readonly ExtAgentMessage[] {
  return Array.isArray(messages) ? messages : [messages as ExtAgentMessage];
}

/** 错误文本归一 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 解析当前插件作用域的能力门禁。
 * 插件经既有安装/启用审批后才处于作用域内，此处以作用域存在作为放行依据。
 */
function resolvePluginScopeGuard(options: ExtRuntimeHostOptions): ExtRuntimeGuard {
  return (): ExtRuntimeGrant => {
    const id = options.resolveExtensionId();
    if (!id || id === UNKNOWN_PLUGIN_ID) {
      return { granted: false, reason: 'scope-required' };
    }
    return { granted: true };
  };
}

/** 解析当前线程，缺失时抛错（需要归属会话才能投递结果/读取上下文） */
function requireThreadId(options: ExtRuntimeHostOptions): string {
  const threadId = options.resolveThreadId();
  if (!threadId) {
    throw new Error('当前无活动会话线程，扩展运行时 API 暂不可用');
  }
  return threadId;
}

/** 构建后台 job 运行上下文（注册返回前 job id 由占位持有，返回后回填） */
function buildPendingJobContext(
  holder: { id: string },
  manager: NonNullable<ReturnType<typeof getIdeAsyncJobManager>>,
  signal: AbortSignal,
): ExtAsyncJobRunContext {
  return {
    get jobId() {
      return holder.id;
    },
    signal,
    isShutdown: () => manager.isClosing(),
  };
}

/** 创建指向真实下游的扩展运行时服务 */
export function createExtensionRuntimeServices(
  options: ExtRuntimeHostOptions,
): ExtRuntimeHostServices {
  const guard = resolvePluginScopeGuard(options);

  return {
    startAsyncJob(label, run, jobOptions) {
      if (!guard('startAsyncJob').granted) {
        throw new Error('扩展运行时能力 startAsyncJob 未获批准（scope-required）');
      }
      const threadId = requireThreadId(options);
      const manager = getIdeAsyncJobManager();
      if (!manager) {
        throw new Error('后台 job 管理器不可用');
      }
      const extensionId = options.resolveExtensionId();
      const holder = { id: '' };
      const job = manager.register({
        threadId,
        ownerId: `ext:${extensionId}`,
        type: 'task',
        label,
        ...(jobOptions?.intent ? { intent: jobOptions.intent } : {}),
        // info 延后到微任务，确保 register 返回并回填 job id 后再执行运行体
        run: signal =>
          Promise.resolve()
            .then(() => run(buildPendingJobContext(holder, manager, signal)))
            .then(capExtensionJobResult),
      });
      if (!job) {
        throw new Error('后台 job 已达并发上限');
      }
      holder.id = job.id;
      return job.id;
    },

    async startAgent(spec, run) {
      if (!guard('startAgent').granted) {
        throw new Error('扩展运行时能力 startAgent 未获批准（scope-required）');
      }
      const threadId = requireThreadId(options);
      const manager = getIdeAsyncJobManager();
      if (!manager) {
        throw new Error('后台 job 管理器不可用');
      }
      const bridge = await getSubagentBridge();
      const extensionId = options.resolveExtensionId();
      const prompt = spec.task ?? spec.description ?? spec.agent ?? '外部 agent';
      const agentId = bridge.registerExternalSubAgent({
        threadId,
        prompt,
        ...(spec.agent ? { agent: spec.agent } : {}),
        ...(spec.model ? { model: spec.model } : {}),
      });
      AgentRegistryCore.global().register({
        id: agentId,
        displayName: agentId,
        kind: 'sub',
        parentId: threadId,
        status: 'running',
        sessionFile: null,
        artifactsDir: null,
      });
      const holder = { id: '' };
      let settled = false;
      const settle = (status: 'completed' | 'failed' | 'stopped', result?: string): void => {
        if (settled) {
          return;
        }
        settled = true;
        bridge.finishExternalSubAgent(agentId, status, result);
        if (status === 'failed') {
          AgentRegistryCore.global().setStatus(agentId, 'aborted');
        } else {
          AgentRegistryCore.global().park(agentId);
        }
      };
      const job = manager.register({
        threadId,
        ownerId: `ext:${extensionId}`,
        type: 'task',
        label: spec.description ?? spec.agent ?? agentId,
        run: signal =>
          // info 延后到微任务，确保 register 返回并回填 job id 后再执行运行体
          Promise.resolve().then(() => {
            const turn: ExtAgentRunContext = {
              id: agentId,
              get jobId() {
                return holder.id;
              },
              signal,
              isShutdown: () => manager.isClosing(),
              append: messages =>
                bridge.appendExternalSubAgentMessages(agentId, toMessageList(messages)),
              setActivity: text =>
                bridge.setExternalSubAgentActivity(agentId, sanitizeExtensionJobText(text)),
            };
            return run(turn).then(
              text => {
                settle('completed', capExtensionJobResult(text));
                return text;
              },
              error => {
                settle('failed', errorMessage(error));
                throw error;
              },
            );
          }),
      });
      if (!job) {
        settle('stopped', '后台 job 已达并发上限');
        throw new Error('后台 job 已达并发上限');
      }
      holder.id = job.id;
      return {
        id: agentId,
        jobId: job.id,
        close: async () => {
          manager.cancel(job.id);
          settle('stopped');
        },
      };
    },

    async getContextBreakdown() {
      if (!guard('contextBreakdown').granted) {
        throw new Error('扩展运行时能力 contextBreakdown 未获批准（scope-required）');
      }
      const threadId = requireThreadId(options);
      const breakdown = buildThreadContextBreakdown(threadId);
      return breakdown ?? undefined;
    },
  };
}

/** 清洗插件活动摘要（供桥接层直接复用） */
export function sanitizeExtensionActivity(text: string): string {
  return sanitizeExtensionJobText(text);
}
