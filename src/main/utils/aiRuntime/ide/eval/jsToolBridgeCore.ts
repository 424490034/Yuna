import type { Deferred, JSValueHandle, QuickJS } from 'quickjs-wasi';

import type { EvalToolBridge, EvalToolBridgeResult } from './evalToolBridgeTypes';
import { errorText } from './evalToolRegistryCore';
import {
  rejectDeferred,
  readToolArgs,
  readToolName,
  toJsonSafeValue,
} from './quickJsBridgeSupport';

// JS 工具桥宿主注册参数
export interface JsToolBridgeRegistrationOptions {
  // 目标 QuickJS 实例
  vm: QuickJS;
  // 宿主工具桥
  bridge: EvalToolBridge;
  // 当前单元格取消信号
  getSignal?: () => AbortSignal | undefined;
}

// JS 工具桥宿主控制面
export interface JsToolBridgeHost {
  // 当前等待结算的调用数量
  pendingCount: () => number;
  // 释放宿主注册
  dispose: () => void;
}

// 把工具桥结果结算到 QuickJS Promise
function settleDeferred(
  vm: QuickJS,
  deferred: Deferred,
  result: EvalToolBridgeResult,
): void {
  if (!result.ok) {
    rejectDeferred(vm, deferred, result.code, result.error);
    return;
  }
  let valueHandle: JSValueHandle;
  try {
    valueHandle = vm.hostToHandle(toJsonSafeValue(result.value));
  } catch {
    valueHandle = vm.hostToHandle(null);
  }
  try {
    deferred.resolve(valueHandle);
  } finally {
    valueHandle.dispose();
  }
}

// 注册同步返回 Promise 的 tool 宿主函数
export function registerJsToolBridge(
  options: JsToolBridgeRegistrationOptions,
): JsToolBridgeHost {
  const { vm, bridge } = options;
  const pending = new Set<Deferred>();
  let disposed = false;

  const hostFunction = vm.newFunction(
    'tool',
    (nameHandle: JSValueHandle | undefined, argsHandle: JSValueHandle | undefined) => {
      const deferred = vm.newPromise();
      const toolName = readToolName(vm, nameHandle);
      const args = readToolArgs(vm, argsHandle);
      const signal = options.getSignal?.();
      pending.add(deferred);

      bridge.call({ tool: toolName, args, signal }).then(
        (result) => {
          pending.delete(deferred);
          if (disposed) {
            return;
          }
          settleDeferred(vm, deferred, result);
        },
        (error: unknown) => {
          pending.delete(deferred);
          if (disposed) {
            return;
          }
          rejectDeferred(vm, deferred, 'handler-error', errorText(error));
        },
      );

      return deferred.handle;
    },
  );

  vm.setProp(vm.global, 'tool', hostFunction);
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
