/**
 * 本地模型窗口语言同步：启动时读取宿主设置中的界面语言，并跟随设置变更广播。
 */
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import { normalizeLocale, useI18n } from '../../../../../agent-chat/src/i18n';
import type { SettingsChangePayload } from '../../../../../agent-chat/src/hooks/settingsChangePatch';

// 设置快照中与语言相关的字段
type LanguageSettings = {
  language?: unknown;
};

// 判断设置变更广播是否涉及语言域
function isLanguageChange(payload: SettingsChangePayload | null | undefined): boolean {
  const domains = Array.isArray(payload?.domains) ? payload.domains : [];
  if (domains.length > 0) {
    return domains.includes('language');
  }
  const path = typeof payload?.path === 'string' ? payload.path.trim() : '';
  return path === '' || path === 'language' || path.startsWith('language.');
}

// 把宿主设置中的界面语言同步到本地模型窗口
export function LocalLlmLanguageSync(): ReactElement | null {
  const { setLocale } = useI18n();

  useEffect(() => {
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    if (!shell) {
      return;
    }
    let active = true;
    let seq = 0;

    // 重新读取设置快照并应用语言，旧响应不覆盖新值
    const refresh = async (): Promise<void> => {
      const mySeq = ++seq;
      try {
        const settings = (await shell.invoke('settings:get')) as LanguageSettings | null;
        if (!active || mySeq !== seq) {
          return;
        }
        if (settings && typeof settings.language === 'string') {
          setLocale(normalizeLocale(settings.language));
        }
      } catch {
        // 读取失败保持当前语言，后续广播或焦点切换会重试
      }
    };

    void refresh();
    const unsubscribe = shell.subscribeSettingsChanged?.((payload) => {
      if (isLanguageChange(payload)) {
        void refresh();
      }
    });
    const handleFocus = (): void => {
      void refresh();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      active = false;
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
      window.removeEventListener('focus', handleFocus);
    };
  }, [setLocale]);

  return null;
}
