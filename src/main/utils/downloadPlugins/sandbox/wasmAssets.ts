import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** QuickJS 运行时资源 */
export interface QuickJsSandboxAssets {
  /** 模块地址 */
  moduleUrl: string;
  /** WASM 字节 */
  wasm: Uint8Array;
}

/** 已缓存的运行时资源 */
let cachedAssets: Promise<QuickJsSandboxAssets> | null = null;

/**
 * 解析 asar 解包路径
 * @param target 原始路径
 * @returns 解包路径
 */
const resolveUnpackedPath = (target: string): string =>
  target.replace(
    `${path.sep}app.asar${path.sep}`,
    `${path.sep}app.asar.unpacked${path.sep}`,
  );

/**
 * 解析 QuickJS 模块与 WASM 路径
 * @returns 模块地址与 WASM 字节
 */
export const loadQuickJsSandboxAssets = (): Promise<QuickJsSandboxAssets> => {
  if (!cachedAssets) {
    cachedAssets = (async () => {
      const modulePath = resolveUnpackedPath(require.resolve('quickjs-wasi'));
      const packagePath = resolveUnpackedPath(
        require.resolve('quickjs-wasi/package.json'),
      );
      const wasmPath = path.join(path.dirname(packagePath), 'quickjs.wasm');
      const wasm = await fsp.readFile(wasmPath);
      return {
        moduleUrl: pathToFileURL(modulePath).href,
        wasm: new Uint8Array(wasm),
      };
    })().catch((error: unknown) => {
      cachedAssets = null;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`无法加载 QuickJS 运行时资源：${message}`);
    });
  }
  return cachedAssets;
};
