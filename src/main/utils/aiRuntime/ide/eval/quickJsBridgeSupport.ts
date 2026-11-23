import type { Deferred, JSValueHandle, QuickJS } from 'quickjs-wasi';

// 判断值是否为普通对象
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 将任意值清洗为可 JSON 序列化的结构
export function toJsonSafeValue(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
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
export function rejectDeferred(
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

// 把任意宿主值结算到 QuickJS Promise
export function settleValueDeferred(vm: QuickJS, deferred: Deferred, value: unknown): void {
  let valueHandle: JSValueHandle;
  try {
    valueHandle = vm.hostToHandle(toJsonSafeValue(value));
  } catch {
    valueHandle = vm.hostToHandle(null);
  }
  try {
    deferred.resolve(valueHandle);
  } finally {
    valueHandle.dispose();
  }
}

// 读取调用方传入的名称
export function readToolName(vm: QuickJS, handle: JSValueHandle | undefined): string {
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

// 读取调用方传入的参数对象
export function readToolArgs(
  vm: QuickJS,
  handle: JSValueHandle | undefined,
): Record<string, unknown> {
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
