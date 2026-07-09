// info Worker 入口源码字符串
// info 通过 new Worker(source, { eval: true }) 加载，无需独立 .js 文件
// info 关键约束：
//   1. 不能 import 主进程模块（worker 在独立 V8 实例）
//   2. require 必须覆盖为白名单（防 fs/net/child_process 逃逸）
//   3. console 必须捕获为 postMessage（防 stdout 污染主进程）
//   4. 输出必须经过 serializeOutput 预检（防 Function/Class 实例逃逸）

import { TOOL_EXEC_CONSTANTS } from './constants';

// info 构造 worker 源码字符串
// info 字符串内的代码不能引用外部变量，所有依赖通过闭包内联
export function buildWorkerSource(): string {
  // info 内联白名单模块列表（worker 内无法 import 主进程常量）
  const allowedModulesJson = JSON.stringify(
    TOOL_EXEC_CONSTANTS.ALLOWED_MODULES,
  );
  const maxLogs = TOOL_EXEC_CONSTANTS.MAX_LOGS;

  return `
'use strict';

// info Worker 内置模块（worker_threads 默认可用）
const { parentPort, workerData } = require('worker_threads');

// info 受控 require — 白名单检查，禁止访问文件系统/网络等敏感模块
const ALLOWED_MODULES = new Set(${allowedModulesJson});
const safeRequire = (moduleName) => {
  if (typeof moduleName !== 'string' || !ALLOWED_MODULES.has(moduleName)) {
    throw new Error("module '" + moduleName + "' is not allowed in tool_exec sandbox");
  }
  return require(moduleName);
};

// info 日志缓冲区（受 MAX_LOGS 限制）
const logs = [];
const pushLog = (level, args) => {
  if (logs.length >= ${maxLogs}) return;
  const msg = args.map((a) => {
    if (a === null) return 'null';
    if (a === undefined) return 'undefined';
    if (typeof a === 'object') {
      try { return JSON.stringify(a); } catch { return String(a); }
    }
    return String(a);
  }).join(' ');
  logs.push('[' + level + '] ' + msg);
  parentPort.postMessage({ type: 'log', entry: '[' + level + '] ' + msg });
};

// info 受控 console — 所有输出捕获为日志推送主进程
const capturedConsole = {
  log: (...args) => pushLog('log', args),
  info: (...args) => pushLog('info', args),
  warn: (...args) => pushLog('warn', args),
  error: (...args) => pushLog('error', args),
  debug: (...args) => pushLog('debug', args),
};

// info 当前 exec 上下文的 pending 工具调用 Promise 映射
// info requestId → { resolve, reject }
const pendingCalls = new Map();

// info 受控 tools.invoke — 通过 postMessage 回主进程执行
const tools = {
  invoke: (name, params) => {
    return new Promise((resolve, reject) => {
      const requestId = 'call_' + Math.random().toString(36).slice(2) + '_' + Date.now();
      pendingCalls.set(requestId, { resolve, reject });
      parentPort.postMessage({
        type: 'callTool',
        requestId,
        name,
        params: params || {},
      });
    });
  },
  log: (level, message, fields) => {
    pushLog(level, [message, fields === undefined ? '' : fields]);
  },
};

// info parallel — 并行执行多个 promise
const parallel = (...promises) => Promise.all(promises);

// info settle — 等待所有 promise，不因单个失败中断
const settle = (...promises) => Promise.allSettled(promises);

// info 原型链 constructor 拦截（防 [].constructor.constructor 逃逸）
// info 所有逃逸链的关键最后一跳都是 Function.prototype.constructor → Function
// info 例如：[].constructor.constructor → Array.constructor → Function
// info 只需阻断 Function.prototype.constructor 即可断开所有逃逸路径
// info 同时拦截 __proto__ 防止通过 ({})['__proto__'] 绕过原型链
(function blockConstructorEscapes() {
  try {
    Object.defineProperty(Function.prototype, 'constructor', {
      get: function () { throw new Error('Access to Function constructor is blocked in tool_exec sandbox'); },
      set: function () {},
      enumerable: false,
      configurable: false,
    });
  } catch (e) { /* ignore */ }
  try {
    Object.defineProperty(Object.prototype, '__proto__', {
      get: function () { throw new Error('Access to __proto__ is blocked in tool_exec sandbox'); },
      set: function () {},
      enumerable: false,
      configurable: false,
    });
  } catch (e) { /* ignore */ }
})();

// info 序列化输出预检（防止 Function/Class 实例逃逸）
// info 通过白名单类型枚举 + 原型链检查双重保险
// info visiting: 当前递归路径上的对象（用于检测真循环引用）
// info visited: 已完成序列化的对象（用于处理共享引用，避免重复序列化）
const serializeOutput = (value, visiting, visited) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'function') {
    throw new Error('tool_exec output cannot be a Function');
  }
  if (typeof value === 'symbol') {
    throw new Error('tool_exec output cannot be a Symbol');
  }
  if (typeof value !== 'object') return value;

  // info 循环引用检测（当前递归路径上已存在该对象）
  if (visiting.has(value)) {
    throw new Error('tool_exec output has circular reference');
  }
  // info 共享引用检测（已完全序列化过，直接返回缓存）
  if (visited.has(value)) {
    return visited.get(value);
  }

  const proto = Object.getPrototypeOf(value);
  const isPlain = proto === null || proto === Object.prototype;
  const isAllowed =
    value instanceof Date ||
    value instanceof RegExp ||
    value instanceof Map ||
    value instanceof Set ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer ||
    Array.isArray(value);
  if (!isPlain && !isAllowed) {
    throw new Error('tool_exec output cannot be a class instance: ' + (proto && proto.constructor ? proto.constructor.name : 'unknown'));
  }

  visiting.add(value);

  if (Array.isArray(value)) {
    const arr = [];
    visited.set(value, arr);
    for (const item of value) arr.push(serializeOutput(item, visiting, visited));
    visiting.delete(value);
    return arr;
  }
  if (value instanceof Map) {
    const m = new Map();
    visited.set(value, m);
    for (const [k, v] of value.entries()) {
      m.set(serializeOutput(k, visiting, visited), serializeOutput(v, visiting, visited));
    }
    visiting.delete(value);
    return m;
  }
  if (value instanceof Set) {
    const s = new Set();
    visited.set(value, s);
    for (const item of value) s.add(serializeOutput(item, visiting, visited));
    visiting.delete(value);
    return s;
  }
  if (value instanceof Date || value instanceof RegExp || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    visited.set(value, value);
    visiting.delete(value);
    return value;
  }
  // info Plain object
  const obj = {};
  visited.set(value, obj);
  for (const key of Object.keys(value)) {
    obj[key] = serializeOutput(value[key], visiting, visited);
  }
  visiting.delete(value);
  return obj;
};

// info 执行用户代码（async 包装支持 top-level await）
// info 通过 new Function 构造沙箱：
//   1. 不暴露 this/require/process/global/__dirname/__filename 等内置
//   2. 显式注入白名单 API
//   3. 代码以 strict mode 运行
const runUserCode = async (code) => {
  const wrappedCode = 'return (async () => {\\n' + code + '\\n})()';
  const fn = new Function(
    'require', 'tools', 'parallel', 'settle', 'console',
    'JSON', 'Math', 'Date', 'Promise', 'Object', 'Array',
    'String', 'Number', 'Boolean', 'Map', 'Set', 'RegExp',
    'Error', 'TypeError', 'RangeError', 'SyntaxError',
    'parseInt', 'parseFloat', 'isNaN', 'isFinite',
    'encodeURIComponent', 'decodeURIComponent',
    'crypto', 'path', 'url', 'querystring',
    // info 遮蔽危险全局对象（防止原型链逃逸）
    'process', 'global', 'globalThis', 'Buffer',
    'eval', 'Function',
    'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
    'setImmediate', 'clearImmediate',
    wrappedCode,
  );
  const safeUndef = undefined;
  return fn(
    safeRequire, tools, parallel, settle, capturedConsole,
    JSON, Math, Date, Promise, Object, Array,
    String, Number, Boolean, Map, Set, RegExp,
    Error, TypeError, RangeError, SyntaxError,
    parseInt, parseFloat, isNaN, isFinite,
    encodeURIComponent, decodeURIComponent,
    require('crypto'), require('path'), require('url'), require('querystring'),
    // info 所有遮蔽变量传 undefined
    safeUndef, safeUndef, safeUndef, safeUndef,
    safeUndef, safeUndef,
    safeUndef, safeUndef, safeUndef, safeUndef,
    safeUndef, safeUndef,
  );
};

// info 监听主线程消息
parentPort.on('message', async (msg) => {
  if (msg.type === 'exec') {
    logs.length = 0;
    try {
      const result = await runUserCode(msg.code);
      const serialized = serializeOutput(result, new WeakSet(), new WeakMap());
      parentPort.postMessage({ type: 'result', result: serialized, logs: logs.slice() });
    } catch (err) {
      parentPort.postMessage({
        type: 'error',
        error: err && err.message ? err.message : String(err),
        logs: logs.slice(),
      });
    }
  } else if (msg.type === 'toolResult') {
    const pending = pendingCalls.get(msg.requestId);
    if (pending) {
      pendingCalls.delete(msg.requestId);
      pending.resolve(msg.result);
    }
  } else if (msg.type === 'toolError') {
    const pending = pendingCalls.get(msg.requestId);
    if (pending) {
      pendingCalls.delete(msg.requestId);
      pending.reject(new Error(msg.error));
    }
  } else if (msg.type === 'abort') {
    // info worker 内无法终止当前 JS 执行，依赖主线程 terminate
    // info 此处仅 reject 所有 pending 工具调用
    for (const [id, pending] of pendingCalls.entries()) {
      pendingCalls.delete(id);
      pending.reject(new Error('aborted'));
    }
  }
});

// info worker 启动信号
parentPort.postMessage({ type: 'log', entry: '[system] tool_exec worker ready' });
`;
}
