import type { LogicFuncProps } from '../../../router';
import { shell } from 'electron';
import { canOpenWebBrowserExternally } from '../../../../../../shared/openclaw/web-browser';

/** 在系统默认浏览器中打开外部链接 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { url } = (requestBody.body || requestBody) as { url?: string };
  if (url && canOpenWebBrowserExternally(url)) {
    shell.openExternal(url);
    return { success: true };
  }
  return { success: false, error: '无法在外部浏览器中打开该 URL' };
}