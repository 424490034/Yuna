/** 在真实模型流对象建立后通知 DSH 助手尝试宿主。 */
import {
  wrapLanguageModel,
  type LanguageModel,
  type LanguageModelMiddleware,
} from 'ai';

/** 一次已成功建立的物理模型流来源。 */
export interface DshAssistantAttemptModelSource {
  readonly provider: string;
  readonly model: string;
}

/**
 * 把物理模型流的建立边界接入 DSH 契约。
 *
 * AI SDK 的 `start-step` 只有收到首个 Provider chunk 后才会产生，不能代表
 * 请求已经开始。`wrapStream` 在 `doStream()` 返回流对象后立即执行，与 DSH
 * 官方在开始迭代前发出 assistant-stream start 的边界一致；建立失败时不会触发。
 */
export function wrapModelWithDshAssistantAttemptObserver(
  model: LanguageModel,
  onStreamOpened: (source: DshAssistantAttemptModelSource) => void,
): LanguageModel {
  if (typeof model === 'string' || model.specificationVersion !== 'v3') {
    return model;
  }

  const middleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    wrapStream: async ({ doStream, params, model: sourceModel }) => {
      const result = await doStream();
      // 与 DSH 官方一致：流对象返回后若已取消，不建立新的助手尝试。
      params.abortSignal?.throwIfAborted();
      onStreamOpened({
        provider: sourceModel.provider,
        model: sourceModel.modelId,
      });
      return result;
    },
  };

  return wrapLanguageModel({ model, middleware });
}
