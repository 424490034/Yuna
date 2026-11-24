// info 插件 ZIP 解包入口：大归档下沉 worker，统一返回条目数与解压字节统计

import { extractZipOffMain } from './zipExtractWorkerClient';
import type { ZipExtractResult } from './zipExtractorCore';

export type { ZipExtractResult } from './zipExtractorCore';

/**
 * 解压 ZIP 到暂存目录（流式读取，大归档走 worker）。
 * @param archivePath 归档路径
 * @param destDir 目标目录
 * @returns 条目数与解压后总字节数
 */
export const extractZip = async (
  archivePath: string,
  destDir: string,
): Promise<ZipExtractResult> => extractZipOffMain(archivePath, destDir);
