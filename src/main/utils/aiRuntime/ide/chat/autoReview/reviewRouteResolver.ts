/**
 * 审查模型选路器：跟随当前对话模型（官方 primary 槽语义）构造审查交换所需的
 * AuxiliarySelection。宿主 llm 服务的 prepareCall 是唯一权威；
 * 服务未挂载时按错误抛出（门按技术失败兜底询问或 fail-closed）。
 */
import type { AuxiliarySelection } from '@deepseek-ai/dsh-auxiliary-model';
import { readRootServiceCompat } from './rootServiceCompat';

/** 官方 llm 服务的最小读取面（仅调用准备） */
interface HostLlmService {
  /** 调用准备（官方交换循环消费；空 config 返回当前会话默认 route） */
  readonly prepareCall?: (config: unknown, signal?: AbortSignal, configure?: unknown) => Promise<unknown>;
}

/**
 * 解析线程的审查模型选路：跟随当前对话模型。
 * @param threadId 线程 id（日志关联用）
 * @param signal 取消信号
 * @returns 审查交换所需的辅助选路（route + prepareCall 配置组合器）
 */
export async function resolveAuxiliarySelection(
  threadId: string,
  signal: AbortSignal,
): Promise<AuxiliarySelection> {
  void threadId;
  // info 宿主 llm 服务缺失（插件运行时未挂载）时按不可用抛出；门按技术失败兜底
  const llm = readRootServiceCompat<HostLlmService>('llm');
  if (!llm || typeof llm.prepareCall !== 'function') {
    throw new Error('auto-review: llm service unavailable');
  }
  if (signal.aborted) {
    throw signal.reason ?? new Error('aborted');
  }
  // info 跟随当前对话模型：route 由宿主 llm 的当前默认给出；
  // prepareCall 是唯一权威（官方交换循环直接消费其返回的 config/stream）
  const prepared = (await llm.prepareCall({}, signal)) as {
    config?: { provider?: string; model?: string; reasoningEffort?: string };
  };
  const config = prepared.config ?? {};
  if (typeof config.provider !== 'string' || typeof config.model !== 'string') {
    throw new Error('auto-review: no review model route resolved');
  }
  return {
    route: { provider: config.provider, model: config.model },
    ...(config.reasoningEffort !== undefined ? { requestedEffort: config.reasoningEffort } : {}),
    configure: (controls) => controls,
  } as AuxiliarySelection;
}
