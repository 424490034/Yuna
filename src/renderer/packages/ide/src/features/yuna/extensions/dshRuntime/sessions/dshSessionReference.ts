/** 单次 DSH session retain 引用的官方生命周期语义。 */
import type {
  DshSessionBinding, DshSessionReference,
} from './dshSessionScopeTypes';

/** 创建引用所需的一次性释放与就绪输入。 */
export interface DshSessionReferenceInput {
  readonly sessionId: string;
  readonly binding: DshSessionBinding;
  readonly signal?: AbortSignal;
  releaseGeneration(): void;
}

/** 释放后拒绝 binding 访问，并让 ready 随引用或 signal 结算。 */
export function createDshSessionReference(input: DshSessionReferenceInput): DshSessionReference {
  let active = true;
  let releaseGeneration: (() => void) | undefined = input.releaseGeneration;
  let resolveReady: (binding: DshSessionBinding) => void = () => {};
  let rejectReadyPromise: (reason: unknown) => void = () => {};
  const ready = new Promise<DshSessionBinding>((resolve, reject) => {
    resolveReady = resolve;
    rejectReadyPromise = reject;
  });
  // 调用方可能只订阅 ready 之外的路径，预先消费拒绝避免未处理异常。
  void ready.catch(() => {});

  /** 取消引用或外部 signal，保留首个 abort reason。 */
  const rejectReady = (signal?: AbortSignal): void => {
    const fallback = new Error(`Session reference "${input.sessionId}" is released`);
    const reason: unknown = signal?.aborted === true ? signal.reason : fallback;
    rejectReadyPromise(reason instanceof Error ? reason : fallback);
  };
  /** release 与 Disposable 共享同一幂等失效入口。 */
  const release = (): void => {
    const callback = releaseGeneration;
    releaseGeneration = undefined;
    if (!active) return;
    active = false;
    rejectReady();
    callback?.();
  };
  /** signal 取消只拒绝 ready，引用仍由调用方显式释放。 */
  const onAbort = (): void => { rejectReady(input.signal); };
  input.signal?.addEventListener('abort', onAbort, { once: true });
  queueMicrotask(() => {
    input.signal?.removeEventListener('abort', onAbort);
    if (!active) return;
    if (input.signal?.aborted === true) rejectReady(input.signal);
    else resolveReady(input.binding);
  });

  return {
    sessionId: input.sessionId,
    get binding(): DshSessionBinding {
      if (!active) throw new Error(`Session reference "${input.sessionId}" is released`);
      return input.binding;
    },
    ready,
    release,
    [Symbol.dispose]: release,
  };
}
