import { readFileSync } from 'node:fs';

// quickjs-wasi 模块类型
export type QuickJsModule = typeof import('quickjs-wasi');

// 缓存已加载的 QuickJS 模块，避免重复解析
let cachedModule: QuickJsModule | null = null;

// 缓存 WASM 字节，多个 VM 可复用同一份内容
let cachedWasmBytes: Uint8Array | null = null;

// 获取 Node 原生模块 API，避免经过测试运行时的模块转换
function getNativeModuleApi(): typeof import('node:module') {
  return process.getBuiltinModule('node:module');
}

// 加载 quickjs-wasi 模块本身
export function loadQuickJsModule(): QuickJsModule {
  if (cachedModule) {
    return cachedModule;
  }
  const nativeRequire = getNativeModuleApi().createRequire(__filename);
  cachedModule = nativeRequire('quickjs-wasi') as QuickJsModule;
  return cachedModule;
}

// 读取 quickjs.wasm 字节内容
export function loadQuickJsWasmBytes(): Uint8Array {
  if (cachedWasmBytes) {
    return cachedWasmBytes;
  }
  const nativeRequire = getNativeModuleApi().createRequire(__filename);
  const wasmPath = nativeRequire.resolve('quickjs-wasi/quickjs.wasm');
  cachedWasmBytes = readFileSync(wasmPath);
  return cachedWasmBytes;
}
