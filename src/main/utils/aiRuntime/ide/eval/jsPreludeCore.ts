import type { JSValueHandle, QuickJS } from 'quickjs-wasi';

import { errorText } from './evalToolRegistryCore';

// 默认 JS 前导代码，安装工具入口与薄封装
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

// JS 前导代码安装选项
export interface JsPreludeInstallOptions {
  // 是否安装工具薄封装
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

// 在用户单元格执行前安装前导代码
export function installJsPrelude(
  vm: QuickJS,
  options: JsPreludeInstallOptions = {},
): void {
  if (options.withToolHelpers) {
    evaluatePrelude(vm, DEFAULT_JS_PRELUDE, '<prelude:default>');
  }
  const additional = options.additional?.trim();
  if (additional) {
    evaluatePrelude(vm, additional, '<prelude:additional>');
  }
}
