/**
 * 审查模型选路器：跟随当前对话模型（官方 primary 槽语义）构造审查交换所需的
 * AuxiliarySelection。宿主 llm 服务的目录与 prepareCall 是唯一权威；
 * 未注册适配器或模型不可用时按 AuxiliaryModelError 语义抛出（门按技术失败兜底）。
 */
import type { AuxiliarySelection, AuxiliarySlot } from '@deepseek-ai/dsh-auxiliary-model';
import { readRootServiceCompat } from './rootServiceCompat';

/** 官方 llm 服务的最小读取面（仅目录与调用准备） */
interface HostLlmService {
  /** 目录读取：返回 provider 目录（含 models 清单） */
  readonly catalog?: () => { providers?: ReadonlyArray<{ id?: string; models?: ReadonlyArray<{ id?: string }> }> };
  /** 调用准备（官方 reviewCore 交换循环消费） */
  readonly prepareCall?: (config: unknown, signal?: AbortSignal, configure?: unknown) => Promise<unknown>;
}

/**
 * 解析线程的审查模型选路。
 * @param threadId 线程 id（当前仅用于日志关联；route 跟随宿主 llm 目录当前模型）
 * @param overrideEntryId 显式审查模型条目覆盖（undefined = 跟随对话模型）
 * @param signal 取消信号
 * @returns 审查交换所需的辅助选路（route + prepareCall 配置组合器）
 */
export async function resolveAuxiliarySelection(
  threadId: string,
  overrideEntryId: string | undefined,
  signal: AbortSignal,
): Promise<AuxiliarySelection> {
  void threadId;
  void overrideEntryId;
  // info 宿主 llm 服务缺失（插件运行时未挂载）时按不可用抛出；门按技术失败兜底
  const llm = readRootServiceCompat<HostLlmService>('llm');
  if (!llm || typeof llm.prepareCall !== 'function') {
    throw new Error('auto-review: llm service unavailable');
  }
  signal.throwIfAborted();
  // info 跟随当前对话模型：route 由宿主 llm 目录的当前默认模型给出；
  // prepareCall 是唯一权威（官方交换循环直接消费其返回的 config/stream）
  const prepared = (await llm.prepareCall({}, signal)) as {
    config?: { provider?: string; model?: string; reasoningEffort?: string };
    retryPolicy?: unknown;
    stream?: unknown;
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

/** 选路器形状与官方 AuxiliarySlot 兼容（仅 resolve；挂接层可直接替换为官方槽） */
export const reviewRouteSlot: Pick<AuxiliarySlot, 'resolve'> = {
  resolve: (primary, signal) => resolveAuxiliarySelection('', undefined, signal ?? new AbortController().signal),
};
