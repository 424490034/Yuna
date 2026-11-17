import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** pdfjs 模块类型 */
export type PdfJsModule = typeof import('pdfjs-dist');

/** 模块缓存 */
let cached: Promise<PdfJsModule> | null = null;

/**
 * 加载 Node 环境 pdfjs 并绑定本地 worker
 * 使用 legacy 构建避免 Node 下依赖 DOM，worker 走随包文件，不访问网络
 * @returns pdfjs 模块
 */
export const loadPdfJs = (): Promise<PdfJsModule> => {
  cached ??= (async () => {
    const module = (await import(
      'pdfjs-dist/legacy/build/pdf.mjs'
    )) as unknown as PdfJsModule;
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
