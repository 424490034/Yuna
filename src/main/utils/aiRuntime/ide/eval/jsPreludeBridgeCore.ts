import type { Deferred, JSValueHandle, QuickJS } from 'quickjs-wasi';

import { EVAL_PRELUDE_BRIDGE_NAME, type EvalPreludeResponse } from './evalPreludeHostCore';
import { errorText } from './evalToolRegistryCore';
import {
  rejectDeferred,
  readToolArgs,
  readToolName,
  settleValueDeferred,
} from './quickJsBridgeSupport';

// JS prelude 桥注册参数
export interface JsPreludeBridgeRegistrationOptions {
  // 目标 QuickJS 实例
  vm: QuickJS;
  // 宿主分发函数
  dispatch: (
    namespace: string,
    parameters: unknown,
    signal?: AbortSignal,
  ) => Promise<EvalPreludeResponse>;
  // 当前单元格取消信号
  getSignal?: () => AbortSignal | undefined;
}

// JS prelude 桥宿主控制面
export interface JsPreludeBridgeHost {
  // 当前等待结算的调用数量
  pendingCount: () => number;
  // 释放宿主注册
  dispose: () => void;
}

// 注册返回 Promise 的 __yuna_prelude__ 宿主函数
export function registerJsPreludeBridge(
  options: JsPreludeBridgeRegistrationOptions,
): JsPreludeBridgeHost {
  const { vm, dispatch } = options;
  const pending = new Set<Deferred>();
  let disposed = false;

  const hostFunction = vm.newFunction(
    EVAL_PRELUDE_BRIDGE_NAME,
    (namespaceHandle: JSValueHandle | undefined, paramsHandle: JSValueHandle | undefined) => {
      const deferred = vm.newPromise();
      const namespace = readToolName(vm, namespaceHandle);
      const parameters = readToolArgs(vm, paramsHandle);
      const signal = options.getSignal?.();
      pending.add(deferred);

      dispatch(namespace, parameters, signal).then(
        (response) => {
          pending.delete(deferred);
          if (disposed) {
            return;
          }
          settleValueDeferred(vm, deferred, response);
        },
        (error: unknown) => {
          pending.delete(deferred);
          if (disposed) {
            return;
          }
          rejectDeferred(vm, deferred, 'prelude-error', errorText(error));
        },
      );

      return deferred.handle;
    },
  );

  vm.setProp(vm.global, EVAL_PRELUDE_BRIDGE_NAME, hostFunction);
  hostFunction.dispose();

  // 释放宿主注册并丢弃未结算调用
  const dispose = (): void => {
    disposed = true;
    pending.clear();
  };

  // 返回当前等待结算的调用数量
  const pendingCount = (): number => pending.size;

  return { pendingCount, dispose };
}
