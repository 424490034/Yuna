import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IpcMainKey } from '../../../consts/ipcRenderer';
import { Theme } from '../../../consts/theme';
import { useUserThemeContext } from '../../../providers/userThemeConfig';
import { useI18n } from '../i18n';
import { DownloaderGlobalStyle } from '../styles/tokens';
import { OnboardingSurface } from './components/OnboardingSurface';
import {
  StatusText,
  WindowRoot,
} from './components/OnboardingWindowStyles';
import { isOnboardingSatisfied, readOnboardingRecord } from './storage';
import { useOnboardingGate } from './useOnboardingGate';
import type { OnboardingRecord } from './types';

/** 独立引导窗口完成回调结果 */
interface CompleteResult {
  /** 主进程是否已持久化 */
  ok?: boolean;
}

/**
 * 读取已持久化的应用主题，保持与主窗口一致
 * @returns 已保存主题，缺失时返回 null
 */
const readPersistedTheme = (): Theme | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem('setting');
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as {
      person?: { theme?: unknown };
    };
    if (parsed.person?.theme === 'dark') {
      return Theme.Dark;
    }
    if (parsed.person?.theme === 'light') {
      return Theme.White;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * 请求主进程记录引导完成
 * @param record 引导记录
 * @returns 是否成功
 */
const requestComplete = async (
  record: OnboardingRecord,
): Promise<boolean> => {
  const bridge = window.electron?.ipcRenderer;
  if (!bridge) {
    return false;
  }
  try {
    const result = (await bridge.invokeMessage(
      IpcMainKey.DownloadOnboardingComplete,
      [record],
    )) as CompleteResult | undefined;
    return result?.ok !== false;
  } catch {
    return false;
  }
};

/**
 * 请求主进程关闭引导窗口
 */
const requestDismiss = async (): Promise<void> => {
  const bridge = window.electron?.ipcRenderer;
  if (!bridge) {
    return;
  }
  try {
    await bridge.invokeMessage(IpcMainKey.DownloadOnboardingDismiss, []);
  } catch {
    // info 关闭请求失败时由用户继续操作窗口
  }
};

/**
 * 独立窗口引导内容
 * 复用免责声明与语言步骤，完成或拒绝后交由主进程关闭窗口
 * @returns 独立引导界面
 */
export const DownloadOnboardingWindow: React.FC = () => {
  // 当前主题
  const { theme } = useUserThemeContext();
  // 应用已保存主题，优先于新窗口默认值
  const persistedTheme = useMemo(() => readPersistedTheme(), []);
  // 生效主题
  const effectiveTheme = persistedTheme ?? theme;
  // 国际化上下文
  const { t } = useI18n();
  // 已保存记录，仅初始化时读取一次
  const initialRecord = useMemo(() => readOnboardingRecord(), []);
  // 独立窗口是否具备主进程通信能力
  const hasBridge = Boolean(window.electron?.ipcRenderer);
  // 已有记录同步主进程是否失败
  const [autoCompleteFailed, setAutoCompleteFailed] = useState(false);

  /**
   * 拒绝引导时关闭窗口
   */
  const handleDecline = useCallback(() => {
    void requestDismiss();
  }, []);

  /**
   * 接受引导后持久化到主进程
   * @param record 引导记录
   */
  const handleAccepted = useCallback((record: OnboardingRecord) => {
    void requestComplete(record);
  }, []);

  // 独立窗口模式下由主进程接管完成，因此只在有通信能力时传入
  const gate = useOnboardingGate({
    onDecline: handleDecline,
    onAccepted: hasBridge ? handleAccepted : undefined,
  });

  useEffect(() => {
    if (!hasBridge || !isOnboardingSatisfied(initialRecord)) {
      return;
    }
    void requestComplete(initialRecord).then((ok) => {
      if (!ok) {
        setAutoCompleteFailed(true);
      }
    });
  }, [hasBridge, initialRecord]);

  // 已有当前版本记录时等待主进程关闭窗口，失败则回落到引导界面重试
  if (hasBridge && isOnboardingSatisfied(initialRecord) && !autoCompleteFailed) {
    return (
      <WindowRoot
        className="download-center-root"
        data-theme={effectiveTheme === Theme.Dark ? 'dark' : 'light'}
      >
        <DownloaderGlobalStyle />
        <StatusText role="status">{t('Finishing setup')}</StatusText>
      </WindowRoot>
    );
  }

  return (
    <WindowRoot
      className="download-center-root"
      data-theme={effectiveTheme === Theme.Dark ? 'dark' : 'light'}
    >
      <DownloaderGlobalStyle />
      <OnboardingSurface
        step={gate.step}
        locale={gate.locale}
        action={gate.action}
        failed={gate.failed}
        onContinue={gate.continueToLanguage}
        onDecline={gate.decline}
        onBack={gate.backToDisclaimer}
        onSubmit={gate.accept}
        onChangeLocale={gate.changeLocale}
      />
    </WindowRoot>
  );
};
