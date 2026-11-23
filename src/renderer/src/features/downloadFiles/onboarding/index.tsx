import React, { type ReactNode } from 'react';
import { DownloadI18nProvider } from '../i18n';
import { DownloadOnboardingWindow } from './DownloadOnboardingWindow';
import { OnboardingSurface } from './components/OnboardingSurface';
import { useOnboardingGate } from './useOnboardingGate';

/** 下载中心引导门禁属性 */
interface DownloadOnboardingGateProps {
  /** 已通过门禁后渲染的内容 */
  children: ReactNode;
  /** 拒绝后关闭下载中心 */
  onDecline: () => void;
}

/**
 * 下载中心引导门禁
 * @param props 组件属性
 * @returns 引导界面或下载中心内容
 */
export const DownloadOnboardingGate: React.FC<DownloadOnboardingGateProps> = (
  props: DownloadOnboardingGateProps,
) => {
  // 组件属性
  const { children, onDecline } = props;
  // 门禁状态
  const gate = useOnboardingGate({ onDecline });

  if (gate.done) {
    return <>{children}</>;
  }

  return (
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
  );
};

/**
 * 首次启动独立引导窗口页面
 * 复用下载中心语言资源与主题令牌
 */
export const DownloadOnboardingPage = () => (
  <DownloadI18nProvider>
    <DownloadOnboardingWindow />
  </DownloadI18nProvider>
);

export {
  DISCLAIMER_VERSION,
  type OnboardingAction,
  type OnboardingLanguageOption,
  type OnboardingRecord,
  type OnboardingStep,
} from './types';
export {
  ONBOARDING_STORAGE_KEY,
  OnboardingStorageError,
  isOnboardingSatisfied,
  parseOnboardingRecord,
  readOnboardingRecord,
  saveOnboardingRecord,
} from './storage';
