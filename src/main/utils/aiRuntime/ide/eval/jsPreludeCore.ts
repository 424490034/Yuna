import type { JSValueHandle, QuickJS } from 'quickjs-wasi';

import { errorText } from './evalToolRegistryCore';

// 默认 JS 前导代码：安装工具助手与 console 输出收集器
export const DEFAULT_JS_PRELUDE = `(function () {
  'use strict';
  var scope = globalThis;
  if (typeof scope.tool !== 'function') {
    return;
  }
  function defineHelper(name, factory) {
    if (typeof scope[name] !== 'undefined') {
      return;
    }
    Object.defineProperty(scope, name, {
      value: factory,
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  defineHelper('read', function (path) {
    return scope.tool('read', { path: path });
  });
  defineHelper('write', function (path, content) {
    return scope.tool('write', { path: path, content: content });
  });
  defineHelper('bash', function (command) {
    return scope.tool('bash', { command: command });
  });
})();
`;

// 默认 console 前导代码：每个单元格独立收集日志，供内核拼接到结果
export const JS_CONSOLE_PRELUDE = `(function () {
  'use strict';
  var scope = globalThis;
  var lines = [];
  Object.defineProperty(scope, '__yunaConsoleLines', {
    value: lines,
    writable: false,
    configurable: false,
    enumerable: false,
  });
  function format(value) {
    if (typeof value === 'string') {
      return value;
    }
    try {
      return JSON.stringify(value);
    } catch (error) {
      return String(value);
    }
  }
  function append(level, args) {
    var parts = [];
    for (var index = 0; index < args.length; index += 1) {
      parts.push(format(args[index]));
    }
    lines.push((level === 'log' ? '' : level + ': ') + parts.join(' '));
  }
  var consoleObject = {};
  var levels = ['log', 'info', 'warn', 'error', 'debug'];
  for (var index = 0; index < levels.length; index += 1) {
    var level = levels[index];
    consoleObject[level] = (function (name) {
      return function () {
        append(name, arguments);
      };
    })(level);
  }
  Object.defineProperty(scope, 'console', {
    value: consoleObject,
    writable: true,
    configurable: true,
    enumerable: false,
  });
})();
`;

// JS 前导代码安装选项
export interface JsPreludeInstallOptions {
  // 是否安装工具助手
  withToolHelpers?: boolean;
  // 追加注入的 prelude 代码
  additional?: string;
}

// 执行一段前导代码，失败时抛出带上下文的错误
function evaluatePrelude(vm: QuickJS, source: string, filename: string): void {
  let handle: JSValueHandle | null = null;
  try {
    handle = vm.evalCode(source, filename);
  } catch (error) {
    throw new Error(`JS 前导代码执行失败: ${errorText(error)}`);
  } finally {
    handle?.dispose();
  }
}

// 为内核安装 console 与可选工具助手
export function installJsPrelude(
  vm: QuickJS,
  options: JsPreludeInstallOptions = {},
): void {
  evaluatePrelude(vm, JS_CONSOLE_PRELUDE, '<prelude:console>');
  if (options.withToolHelpers) {
    evaluatePrelude(vm, DEFAULT_JS_PRELUDE, '<prelude:default>');
  }
  const additional = options.additional?.trim();
  if (additional) {
    evaluatePrelude(vm, additional, '<prelude:additional>');
  }
}

// 清空当前单元格的 console 日志
export function resetJsConsole(vm: QuickJS): void {
  let handle: JSValueHandle | null = null;
  try {
    handle = vm.evalCode(
      "globalThis.__yunaConsoleLines && (globalThis.__yunaConsoleLines.length = 0)",
      '<prelude:console-reset>',
    );
  } catch {
    // console 不可用时忽略重置错误
  } finally {
    handle?.dispose();
  }
}

// 读取当前单元格的 console 日志文本
export function readJsConsole(vm: QuickJS): string {
  let handle: JSValueHandle | null = null;
  try {
    handle = vm.evalCode(
      "globalThis.__yunaConsoleLines ? globalThis.__yunaConsoleLines.join('\\n') : ''",
      '<prelude:console-read>',
    );
    const text = vm.dump(handle);
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  } finally {
    handle?.dispose();
  }
}
