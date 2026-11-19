import React from 'react';
import type { AppLocale } from '../../i18n/types';
import type { OnboardingAction, OnboardingStep } from '../types';
import { DisclaimerStep } from './DisclaimerStep';
import { LanguageStep } from './LanguageStep';
import { Surface } from './styles';

/** 引导页面属性 */
interface OnboardingSurfaceProps {
  /** 当前步骤 */
  step: OnboardingStep;
  /** 当前语言 */
  locale: AppLocale;
  /** 当前操作状态 */
  action: OnboardingAction;
  /** 是否保存失败 */
  failed: boolean;
  /** 进入语言步骤 */
  onContinue: () => void;
  /** 拒绝并关闭下载中心 */
  onDecline: () => void;
  /** 返回免责声明 */
  onBack: () => void;
  /** 提交同意 */
  onSubmit: () => void;
  /** 切换语言 */
  onChangeLocale: (locale: AppLocale) => void;
}

/**
 * 下载中心引导页面
 * @param props 组件属性
 * @returns 引导界面
 */
export const OnboardingSurface: React.FC<OnboardingSurfaceProps> = (
  props: OnboardingSurfaceProps,
) => {
  // 组件属性
  const {
    step,
    locale,
    action,
    failed,
    onContinue,
    onDecline,
    onBack,
    onSubmit,
    onChangeLocale,
  } = props;

  return (
    <Surface
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-onboarding-title"
    >
      {step === 'disclaimer' ? (
        <DisclaimerStep
          action={action}
          onContinue={onContinue}
          onDecline={onDecline}
        />
      ) : (
        <LanguageStep
          locale={locale}
          action={action}
          failed={failed}
          onChangeLocale={onChangeLocale}
          onBack={onBack}
          onSubmit={onSubmit}
        />
      )}
    </Surface>
  );
};
