/**
 * 侧路问答（/btw）执行服务：只读写侧路历史，不写主会话。
 *
 * 依赖注入（模型解析/构造/生成），便于脱离运行时与主进程图单测。
 */

import { buildSideTurnMessages, createSideTurnStore, type SideTurnStore } from './sideTurnCore';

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

/** 运行器形状 */
export interface BtwTurnRunner {
  /** 运行一次侧路问答 */
  run(params: { threadId: string; modelId?: string; question: string }): Promise<{
    ok: boolean;
    answer?: string;
    error?: string;
  }>;
  /** 清空线程侧路历史 */
  clear(threadId: string): void;
}

/**
 * 创建侧路问答运行器
 *
 * @param deps 模型与存储依赖
 * @returns 运行器
 */
export function createBtwTurnRunner(deps: BtwTurnRunnerDeps): BtwTurnRunner {
  const store = deps.store ?? createSideTurnStore();
  return {
    async run(params) {
      const question = params.question.trim();
      if (!question) {
        return { ok: false, error: '问题为空' };
      }
      const resolution = deps.resolve(params.modelId, params.threadId);
      if (!resolution.ok) {
        return { ok: false, error: resolution.error ?? '模型不可用' };
      }
      const history = store.read(params.threadId);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 120_000);
      try {
        const result = await deps.generate({
          model: deps.createModel(resolution.config),
          system:
            '你是侧路问答助手。回答需简洁、直接，基于给定侧路历史与当前问题；' +
            '不要假设已执行任何工具或修改文件。',
          messages: buildSideTurnMessages(history, question),
          abortSignal: controller.signal,
        });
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
        return { ok: true, answer };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      } finally {
        clearTimeout(timer);
      }
    },
    clear(threadId: string): void {
      store.clear(threadId);
    },
  };
}
