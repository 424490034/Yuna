import type { LogicFuncProps } from '../../../router';
import { shell } from 'electron';

/** 在文件管理器中显示指定文件 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { filePath } = (requestBody.body || requestBody) as { filePath?: string };
  if (!filePath) return { ok: false, error: '缺少 filePath 参数' };
  shell.showItemInFolder(filePath);
  return { success: true };
}