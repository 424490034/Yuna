import type { LogicFuncProps } from '../../../router';

/** 列出指定文件的可用打开方式（当前返回系统默认） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { filePath } = (requestBody.body || requestBody) as { filePath?: string };
  if (!filePath) return { ok: false, error: '缺少 filePath 参数' };
  return { handlers: [{ id: 'default', name: '系统默认', isDefault: true }] };
}