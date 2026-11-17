/**
 * QuickJS 沙箱工作线程源码
 * 当前运行时关闭 EVAL intrinsic 会同时阻断脚本求值，故保留解释器能力，
 * 由预置脚本移除 eval、Function 及函数构造器入口。
 */
export const SANDBOX_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');

const state = new Int32Array(
  workerData.hostBuffer,
  0,
  4,
);
const data = new Uint8Array(
  workerData.hostBuffer,
  workerData.hostHeaderBytes,
  workerData.hostCapacity,
);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function finish(ok, payload) {
  if (ok) {
    parentPort.postMessage({ type: 'done', ok: true, resultJson: payload });
    return;
  }
  parentPort.postMessage({ type: 'done', ok: false, error: String(payload) });
}

function callHost(operation, payload, timeoutMs) {
  const bytes = encoder.encode(payload);
  const length = Math.min(bytes.length, data.length);
  data.set(bytes.subarray(0, length));
  Atomics.store(state, 0, 0);
  Atomics.store(state, 1, length);
  Atomics.store(state, 2, 0);
  parentPort.postMessage({ type: 'host-call', operation, payloadLength: length });
  const waited = Atomics.wait(state, 0, 0, timeoutMs);
  if (waited === 'timed-out') {
    throw new Error('宿主调用超时');
  }
  const status = Atomics.load(state, 2);
  const resultLength = Math.min(Atomics.load(state, 1), data.length);
  const text = decoder.decode(data.subarray(0, resultLength));
  if (status !== 0) {
    try {
      const parsed = JSON.parse(text);
      const message = String(parsed && parsed.message ? parsed.message : text);
      const code = parsed && parsed.code ? String(parsed.code) : '';
      throw new Error(code ? code + ': ' + message : message);
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error(text || '宿主调用失败');
      }
      throw error;
    }
  }
  return text;
}

function describeHandle(vm, handle) {
  try {
    const value = vm.dump(handle);
    if (value instanceof Error) {
      return value.message;
    }
    if (value && typeof value === 'object' && typeof value.message === 'string') {
      return value.message;
    }
    return String(value);
  } catch (error) {
    return '插件钩子执行失败';
  }
}

function settle(vm, handle, deadline) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let outcome = null;
    vm.resolvePromise(handle).then(
      (value) => { outcome = value; settled = true; },
      (error) => {
        outcome = {
          error: vm.newString(String(error && error.message ? error.message : error)),
        };
        settled = true;
      },
    );
    function tick() {
      if (settled) {
        resolve(outcome);
        return;
      }
      if (Date.now() > deadline) {
        reject(new Error('插件钩子执行超时'));
        return;
      }
      try {
        vm.executePendingJobs();
      } catch (error) {
        reject(error);
        return;
      }
      setTimeout(tick, 0);
    }
    tick();
  });
}

async function run() {
  let deadline = Number.POSITIVE_INFINITY;
  let QuickJS;
  let Intrinsics;
  try {
    const module = await import(workerData.moduleUrl);
    QuickJS = module.QuickJS;
    Intrinsics = module.Intrinsics;
  } catch (error) {
    finish(false, '无法加载 QuickJS 运行时：' + String(error && error.message ? error.message : error));
    return;
  }
  let vm;
  try {
    vm = await QuickJS.create({
      wasm: workerData.wasm,
      memoryLimit: workerData.memoryLimitBytes,
      intrinsics: Intrinsics.ALL & ~Intrinsics.PROXY,
      interruptHandler: () => Date.now() > deadline,
    });
  } catch (error) {
    finish(false, 'QuickJS 运行时初始化失败：' + String(error && error.message ? error.message : error));
    return;
  }
  deadline = Date.now() + workerData.timeoutMs;
  try {
    const hostFunction = vm.newFunction('__yunaHostCall', (operationHandle, payloadHandle) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error('插件钩子执行超时');
      }
      const result = callHost(
        operationHandle.toString(),
        payloadHandle.toString(),
        remaining,
      );
      return vm.newString(result);
    });
    vm.setProp(vm.global, '__yunaHostCall', hostFunction);
    hostFunction.dispose();
    vm.evalCode(workerData.bootstrapSource, '<yuna-bootstrap>').dispose();
    vm.evalCode(workerData.scriptSource, '<plugin>').dispose();
    const invocation = workerData.commandId
      ? '__yunaRunCommand(' +
        JSON.stringify(workerData.commandId) +
        ', ' +
        JSON.stringify(workerData.contextJson) +
        ')'
      : '__yunaRun(' +
        JSON.stringify(workerData.hookName) +
        ', ' +
        JSON.stringify(workerData.contextJson) +
        ')';
    const handle = vm.evalCode(invocation, '<yuna-hook>');
    let outcome;
    try {
      outcome = await settle(vm, handle, deadline);
    } finally {
      handle.dispose();
    }
    if (outcome && outcome.error) {
      finish(false, describeHandle(vm, outcome.error));
      return;
    }
    const dumped = outcome ? vm.dump(outcome.value) : null;
    const resultJson =
      typeof dumped === 'string'
        ? dumped
        : JSON.stringify(dumped === undefined ? null : dumped);
    finish(true, resultJson);
  } catch (error) {
    if (Date.now() >= deadline) {
      finish(false, '插件钩子执行超时');
      return;
    }
    const detail =
      error && error.message
        ? error.message
        : error && error.stack
          ? error.stack
          : String(error);
    finish(false, String(detail).slice(0, 2000));
  } finally {
    try {
      vm.dispose();
    } catch (error) {
      /* 释放失败不影响结果 */
    }
  }
}

run();
`;
