// info 扩展脚本测试沙箱：在隔离上下文中加载真实 UMD 扩展源码
// info 不复制实现，测试对象与浏览器运行的是同一份文件

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 扩展资源根目录 */
const EXTENSION_ROOT = path.join(process.cwd(), 'resources', 'browser-relay', 'extension');

/** 沙箱选项 */
export interface ExtensionSandboxOptions {
  /** 注入的文档对象 */
  document?: Document;
  /** 注入的额外全局变量 */
  globals?: Record<string, unknown>;
}

/** 扩展测试沙箱 */
export interface ExtensionSandbox {
  /** 运行一个扩展脚本 */
  run(relativePath: string): void;
  /** 读取扩展命名空间 */
  relay(): Record<string, unknown>;
}

/**
 * 创建扩展脚本沙箱
 * @param options 选项
 */
export function createExtensionSandbox(options: ExtensionSandboxOptions = {}): ExtensionSandbox {
  const sandbox: Record<string, unknown> = {
    console,
    URL,
    setTimeout,
    clearTimeout,
    Math,
    Date,
    JSON,
    Promise,
    Set,
    Map,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  if (options.document) {
    sandbox.document = options.document;
  }
  if (options.globals) {
    for (const [key, value] of Object.entries(options.globals)) {
      sandbox[key] = value;
    }
  }
  vm.createContext(sandbox);
  return {
    run(relativePath: string): void {
      const filename = path.join(EXTENSION_ROOT, relativePath);
      vm.runInContext(readFileSync(filename, 'utf8'), sandbox, { filename });
    },
    relay(): Record<string, unknown> {
      return sandbox.YunaRelay as Record<string, unknown>;
    },
  };
}
