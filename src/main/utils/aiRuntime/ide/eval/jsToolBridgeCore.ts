import type { Deferred, JSValueHandle, QuickJS } from 'quickjs-wasi';

import type { EvalToolBridge, EvalToolBridgeResult } from './evalToolBridgeTypes';
import { errorText } from './evalToolRegistryCore';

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

// 判断值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 将任意值清洗为可 JSON 序列化的结构
function toJsonSafeValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') {
    return null;
  }
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return null;
    }
    seen.add(value);
    const items = value.map((item) => toJsonSafeValue(item, seen));
    seen.delete(value);
    return items;
  }
  if (typeof value === 'object') {
    if (seen.has(value)) {
      return null;
    }
    seen.add(value);
    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
      result[key] = toJsonSafeValue(source[key], seen);
    }
    seen.delete(value);
    return result;
  }
  return null;
}

// 为 QuickJS 错误对象设置字符串属性
function setErrorStringProp(vm: QuickJS, error: JSValueHandle, key: string, value: string): void {
  const valueHandle = vm.newString(value);
  try {
    vm.setProp(error, key, valueHandle);
  } finally {
    valueHandle.dispose();
  }
}

// 用错误信息拒绝待结算的 QuickJS Promise
function rejectDeferred(
  vm: QuickJS,
  deferred: Deferred,
  code: string,
  message: string,
): void {
  const error = vm.newError(message);
  try {
    setErrorStringProp(vm, error, 'name', 'EvalToolError');
    setErrorStringProp(vm, error, 'code', code);
    deferred.reject(error);
  } finally {
    error.dispose();
  }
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

// 读取调用方传入的工具名称
function readToolName(vm: QuickJS, handle: JSValueHandle | undefined): string {
  if (!handle) {
    return '';
  }
  try {
    if (handle.isString) {
      return handle.toString();
    }
    const dumped = vm.dump(handle);
    return typeof dumped === 'string' ? dumped : '';
  } catch {
    return '';
  }
}

// 读取调用方传入的工具参数
function readToolArgs(vm: QuickJS, handle: JSValueHandle | undefined): Record<string, unknown> {
  if (!handle) {
    return {};
  }
  try {
    const dumped = vm.dump(handle);
    return isRecord(dumped) ? dumped : {};
  } catch {
    return {};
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
