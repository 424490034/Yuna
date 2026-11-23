import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** pdfjs 模块类型 */
export type PdfJsModule = typeof import('pdfjs-dist');

/** 模块缓存 */
let cached: Promise<PdfJsModule> | null = null;

/** 原生动态导入签名 */
type NativeImporter = (specifier: string) => Promise<unknown>;

/** 绕过打包器/转译器改写的原生动态导入 */
const nativeImport = new Function(
  'specifier',
  'return import(specifier)',
) as NativeImporter;

/**
 * 加载 pdfjs 模块：优先动态导入，失败时回退 Node 原生 require 与原生 import。
 * Jest 的 CommonJS 运行时会把动态导入改写成 require，而 pdfjs 的 mjs 构建
 * 含 import.meta，必须走 Node 原生 ESM 加载路径。
 */
async function loadPdfJsModule(): Promise<PdfJsModule> {
  try {
    return (await import(
      'pdfjs-dist/legacy/build/pdf.mjs'
    )) as unknown as PdfJsModule;
  } catch {
    const requireFromHere = createRequire(__filename);
    try {
      return requireFromHere(
        'pdfjs-dist/legacy/build/pdf.mjs',
      ) as PdfJsModule;
    } catch {
      return (await nativeImport(
        'pdfjs-dist/legacy/build/pdf.mjs',
      )) as PdfJsModule;
    }
  }
}

/**
 * 加载 Node 环境 pdfjs 并绑定本地 worker
 * 使用 legacy 构建避免 Node 下依赖 DOM，worker 走随包文件，不访问网络
 * @returns pdfjs 模块
 */
export const loadPdfJs = (): Promise<PdfJsModule> => {
  cached ??= (async () => {
    const module = await loadPdfJsModule();
    const requireFromHere = createRequire(__filename);
    const packageFile = requireFromHere.resolve('pdfjs-dist/package.json');
    const workerFile = path.join(
      path.dirname(packageFile),
      'legacy/build/pdf.worker.mjs',
    );
    module.GlobalWorkerOptions.workerSrc = pathToFileURL(workerFile).href;
    return module as unknown as PdfJsModule;
  })();
  return cached;
};
