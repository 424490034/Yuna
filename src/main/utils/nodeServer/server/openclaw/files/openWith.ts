import type { LogicFuncProps } from '../../../router';
import { shell } from 'electron';

/** 使用系统默认程序打开文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { filePath } = (requestBody.body || requestBody) as { filePath?: string };
  if (!filePath) return { ok: false, error: '缺少 filePath 参数' };
  try {
    const error = await shell.openPath(filePath);
    return { success: !error, error: error || undefined };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '打开文件失败' };
  }
}