/**
 * 侧路问答（/btw）执行服务：只读写侧路历史，不写主会话。
 *
 * 依赖注入（模型解析/构造/生成），便于脱离运行时与主进程图单测。
 */

import {
  buildSideTurnMessages,
  createSideTurnStore,
  SIDE_CHANNEL_NO_TOOLS_REMINDER,
  type SideTurnStore,
} from './sideTurnCore';

/** 模型解析结论（结构兼容宿主解析器） */
export interface BtwModelResolution {
  /** 是否可用 */
  ok: boolean;
  /** 模型运行时配置 */
  config?: unknown;
  /** 失败原因 */
  error?: string;
}

/** 生成入参（最小契约） */
export interface BtwGenerateOptions {
  /** 语言模型 */
  model: unknown;
  /** 系统提示 */
  system: string;
  /** 消息 */
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 中止信号 */
  abortSignal: AbortSignal;
}

/** 生成函数 */
export type BtwGenerate = (options: BtwGenerateOptions) => Promise<{ text?: string }>;

/** 运行器依赖 */
export interface BtwTurnRunnerDeps {
  /** 模型解析 */
  resolve: (modelId?: string, threadId?: string) => BtwModelResolution;
  /** 模型构造 */
  createModel: (config: unknown) => unknown;
  /** 文本生成 */
  generate: BtwGenerate;
  /** 侧路历史存储（缺省进程级隔离存储） */
  store?: SideTurnStore;
}

/** 侧路问答产出 */
export interface BtwTurnResult {
  /** 是否成功 */
  ok: boolean;
  /** 回答正文 */
  answer?: string;
  /** 失败原因 */
  error?: string;
  /** 侧路轮 id（成功时返回；回填按轮定位） */
  turnId?: string;
  /** 是否被取消 */
  cancelled?: boolean;
}

/** 运行器形状 */
export interface BtwTurnRunner {
  /** 运行一次侧路问答 */
  run(params: {
    threadId: string;
    modelId?: string;
    question: string;
    /** 外部中止信号（取消安全；中止不写侧路历史） */
    abortSignal?: AbortSignal;
  }): Promise<BtwTurnResult>;
  /** 清空线程侧路历史 */
  clear(threadId: string): void;
  /** 取消线程进行中的侧路问答；无进行中请求返回 false */
  cancel(threadId: string): boolean;
  /** 读取指定侧路轮的一次性回填文本；无记录返回 null */
  backfill(threadId: string, turnId: string, maxChars?: number): string | null;
}

/**
 * 创建侧路问答运行器
 *
 * @param deps 模型与存储依赖
 * @returns 运行器
 */
export function createBtwTurnRunner(deps: BtwTurnRunnerDeps): BtwTurnRunner {
  const store = deps.store ?? createSideTurnStore();
  /** 各线程进行中的侧路问答控制器（取消安全：只中止本次生成） */
  const activeControllers = new Map<string, AbortController>();

  /** 判定是否已取消（内部超时或外部中止） */
  const isCancelled = (controller: AbortController): boolean => controller.signal.aborted;

  return {
    async run(params) {
      const question = params.question.trim();
      if (!question) {
        return { ok: false, error: '问题为空' };
      }
      if (activeControllers.has(params.threadId)) {
        return { ok: false, error: '已有侧路问答进行中' };
      }
      const resolution = deps.resolve(params.modelId, params.threadId);
      if (!resolution.ok) {
        return { ok: false, error: resolution.error ?? '模型不可用' };
      }
      const history = store.read(params.threadId);
      const controller = new AbortController();
      activeControllers.set(params.threadId, controller);
      /** 外部中止信号透传（与内部超时共用同一生命周期） */
      const onExternalAbort = (): void => controller.abort();
      if (params.abortSignal?.aborted) {
        controller.abort();
      } else {
        params.abortSignal?.addEventListener('abort', onExternalAbort, { once: true });
      }
      const timer = setTimeout(() => controller.abort(), 120_000);
      try {
        const result = await deps.generate({
          model: deps.createModel(resolution.config),
          system:
            `${SIDE_CHANNEL_NO_TOOLS_REMINDER}\n\n` +
            '你是侧路问答助手。回答需简洁、直接，基于给定侧路历史与当前问题；' +
            '不要假设已执行任何工具或修改文件。',
          messages: buildSideTurnMessages(history, question),
          abortSignal: controller.signal,
        });
        // info 取消后即使模型迟到返回也不写侧路历史（防污染）
        if (isCancelled(controller)) {
          return { ok: false, error: '已取消', cancelled: true };
        }
        const answer = result.text?.trim() ?? '';
        if (!answer) {
          return { ok: false, error: '模型未返回内容' };
        }
        const turnId = `btw-${Date.now()}`;
        const now = Date.now();
        store.append({
          threadId: params.threadId,
          turnId,
          role: 'user',
          content: question,
          createdAt: now,
        });
        store.append({
          threadId: params.threadId,
          turnId,
          role: 'assistant',
          content: answer,
          createdAt: now + 1,
        });
        return { ok: true, answer, turnId };
      } catch (error) {
        if (isCancelled(controller)) {
          return { ok: false, error: '已取消', cancelled: true };
        }
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      } finally {
        clearTimeout(timer);
        params.abortSignal?.removeEventListener('abort', onExternalAbort);
        activeControllers.delete(params.threadId);
      }
    },
    clear(threadId: string): void {
      store.clear(threadId);
      activeControllers.get(threadId)?.abort();
    },
    cancel(threadId: string): boolean {
      const controller = activeControllers.get(threadId);
      if (!controller) {
        return false;
      }
      controller.abort();
      return true;
    },
    backfill(threadId: string, turnId: string, maxChars?: number): string | null {
      if (!turnId.trim()) {
        return null;
      }
      const text = store.buildInjection(
        threadId,
        turnId,
        maxChars === undefined ? undefined : maxChars,
      );
      return text.trim() ? text : null;
    },
  };
}
