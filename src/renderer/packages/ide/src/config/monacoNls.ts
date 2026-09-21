/**
 * Monaco NLS 语言包引导（IDE 窗口专用）
 * 必须在 monaco-editor 模块求值前调用 initMonacoNls()，
 * 否则编辑器内置文案（右键菜单/命令面板等）会以英文固化为默认回退。
 */
import { axiosInstance } from './setupAxios';

/** IDE 设置 RPC 端点（与 yunaShell 的 settings:get 通道同源） */
const IDE_SETTINGS_RPC_URL = '/ide/settings/rpc';

/**
 * 读取持久化的 IDE 语言设置
 * nodeServer 不可达（纯浏览器开发）或未保存过设置时回落 zh-CN（与 i18n 默认语言一致）
 */
async function readIdeLanguage(): Promise<'en' | 'zh-CN'> {
  try {
    const resp = await axiosInstance.post(IDE_SETTINGS_RPC_URL, {
      action: 'get',
    });
    const payload = resp.data as { settings?: { language?: unknown } } | null;
    return payload?.settings?.language === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

/**
 * 按语言设置注入 Monaco 语言包
 * zh-CN：通过适配器异步加载简体中文语言包（按需 chunk，不增主包体积）；
 * en：跳过注入，使用 Monaco 内置英文文案
 */
export async function initMonacoNls(): Promise<void> {
  const language = await readIdeLanguage();
  if (language === 'en') {
    return;
  }
  const nlsAdapter = await import('monaco-editor-nls-adapter');
  // info initAsync 内部已捕获加载失败并回退英文（返回 false），此处无需额外兜底
  await nlsAdapter.initAsync('zh-hans');
}
