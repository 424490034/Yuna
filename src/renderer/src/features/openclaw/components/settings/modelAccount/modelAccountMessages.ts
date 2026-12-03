/**
 * Model account 面板文案
 * 复用 IDE 语言设置，缺省简体中文；仅覆盖面板静态文案。
 */
import { StoreStorageKey } from '../../../../../consts/storage';

/** 面板支持的语言 */
export type ModelAccountLocale = 'zh-CN' | 'en';

/** 面板文案键 */
type ModelAccountTextKey =
  | 'title'
  | 'description'
  | 'listLabel'
  | 'cardLabel'
  | 'loading'
  | 'empty'
  | 'loadFailed'
  | 'credentialReady'
  | 'credentialMissing'
  | 'credentialLine'
  | 'endpointMissing'
  | 'login'
  | 'loginFor'
  | 'loginIncomplete'
  | 'loginFailed'
  | 'logout'
  | 'logoutFor'
  | 'logoutSuccess'
  | 'logoutIncomplete'
  | 'logoutFailed'
  | 'refreshModels'
  | 'refreshModelsFor'
  | 'discoverUnavailable'
  | 'discoverSuccess'
  | 'discoverIncomplete'
  | 'discoverFailed'
  | 'noModels'
  | 'unknown';

/** 文案字典 */
type ModelAccountMessages = Record<ModelAccountTextKey, string>;

/** 简体中文文案 */
const ZH_MESSAGES: ModelAccountMessages = {
  title: '模型账号',
  description: '查看 Kiro / Devin / Modal / Bifrost 的账户凭据状态与模型目录',
  listLabel: '模型账号列表',
  cardLabel: '{{name}} 账户',
  loading: '加载中...',
  empty: '暂无模型账号',
  loadFailed: '加载模型账号失败',
  credentialReady: '凭据已就绪',
  credentialMissing: '缺少凭据',
  credentialLine: '{{source}}：{{value}}',
  endpointMissing: '未配置端点',
  login: '登录',
  loginFor: '登录 {{name}}',
  loginIncomplete: '登录未完成',
  loginFailed: '登录失败：{{error}}',
  logout: '退出登录',
  logoutFor: '退出 {{name}} 的登录',
  logoutSuccess: '已退出登录',
  logoutIncomplete: '没有可移除的登录凭据',
  logoutFailed: '退出登录失败：{{error}}',
  refreshModels: '刷新模型',
  refreshModelsFor: '刷新 {{name}} 的模型',
  discoverUnavailable: '模型发现不可用：{{reason}}',
  discoverSuccess: '已发现 {{count}} 个模型',
  discoverIncomplete: '模型发现未完成',
  discoverFailed: '模型发现失败：{{error}}',
  noModels: '暂无模型目录',
  unknown: '未知错误',
};

/** 英文文案 */
const EN_MESSAGES: ModelAccountMessages = {
  title: 'Model accounts',
  description: 'Review credential status and model catalog for Kiro / Devin / Modal / Bifrost',
  listLabel: 'Model account list',
  cardLabel: '{{name}} account',
  loading: 'Loading...',
  empty: 'No model accounts',
  loadFailed: 'Failed to load model accounts',
  credentialReady: 'Credential ready',
  credentialMissing: 'Missing credential',
  credentialLine: '{{source}}: {{value}}',
  endpointMissing: 'No endpoint configured',
  login: 'Log in',
  loginFor: 'Log in to {{name}}',
  loginIncomplete: 'Login incomplete',
  loginFailed: 'Login failed: {{error}}',
  logout: 'Log out',
  logoutFor: 'Log out of {{name}}',
  logoutSuccess: 'Logged out',
  logoutIncomplete: 'No login credential to remove',
  logoutFailed: 'Logout failed: {{error}}',
  refreshModels: 'Refresh models',
  refreshModelsFor: 'Refresh models for {{name}}',
  discoverUnavailable: 'Model discovery unavailable: {{reason}}',
  discoverSuccess: 'Discovered {{count}} model(s)',
  discoverIncomplete: 'Model discovery incomplete',
  discoverFailed: 'Model discovery failed: {{error}}',
  noModels: 'No model catalog',
  unknown: 'Unknown error',
};

/** 翻译函数 */
export type ModelAccountTranslate = (
  key: ModelAccountTextKey,
  params?: Record<string, string | number>,
) => string;

/** 替换文案占位符 */
function interpolate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = params[key];
    return value === undefined ? '' : String(value);
  });
}

/** 按语言创建翻译函数 */
export function createModelAccountTranslate(
  locale: ModelAccountLocale,
): ModelAccountTranslate {
  const messages = locale === 'en' ? EN_MESSAGES : ZH_MESSAGES;
  return (key, params) => interpolate(messages[key], params);
}

/** 归一化语言标识 */
function normalizeLocale(raw: unknown): ModelAccountLocale | null {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value.startsWith('en')) {
    return 'en';
  }
  if (value.startsWith('zh')) {
    return 'zh-CN';
  }
  return null;
}

/** 读取当前面板语言：优先 IDE 设置，其次浏览器语言 */
export function detectModelAccountLocale(): ModelAccountLocale {
  if (typeof window !== 'undefined') {
    try {
      const settings = window.electron?.store?.get<Record<string, unknown>>(
        StoreStorageKey.IdeYunaSettingsStore,
      );
      const stored = normalizeLocale(settings?.language);
      if (stored) {
        return stored;
      }
    } catch {
      // info 设置不可读时回退浏览器语言
    }
  }
  if (typeof navigator !== 'undefined') {
    const browser = normalizeLocale(navigator.language);
    if (browser) {
      return browser;
    }
  }
  return 'zh-CN';
}
