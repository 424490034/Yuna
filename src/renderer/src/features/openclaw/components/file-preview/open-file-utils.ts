/**
 * 文件打开工具
 * 提供系统默认程序打开文件的回退逻辑
 */
import { invokeIpc } from '../../lib/api-client';

/* 需要通过系统默认程序打开的扩展名列表 */
export const DIRECT_OPEN_FALLBACK_EXTS = ['.pdf', '.xls', '.xlsx'];

/* 判断是否为需要系统程序打开的扩展名 */
export function isDirectOpenFallbackExt(ext: string): boolean {
  return DIRECT_OPEN_FALLBACK_EXTS.includes(ext.toLowerCase());
}

/* 判断文件是否应提供系统默认程序打开回退 */
export function shouldOfferDirectOpenFallback(ext: string, mimeType: string): boolean {
  return isDirectOpenFallbackExt(ext) || mimeType === 'application/pdf';
}

/* 通过系统默认程序打开文件 */
export async function confirmAndOpenFile(filePath: string): Promise<void> {
  await invokeIpc('shell:openPath', filePath);
}
