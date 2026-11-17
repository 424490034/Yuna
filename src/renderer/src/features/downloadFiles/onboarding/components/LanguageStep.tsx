import React from 'react';
import { DownloaderButton } from '../../components/ui/Button';
import { useI18n } from '../../i18n';
import type { AppLocale } from '../../i18n/types';
import type {
  OnboardingAction,
  OnboardingLanguageOption,
} from '../types';
import {
  Card,
  Description,
  ErrorText,
  Footer,
  Header,
  LanguageCode,
  LanguageGrid,
  LanguageName,
  LanguageOption,
  StepLabel,
  Title,
} from './styles';

/** 可选语言 */
const LANGUAGE_OPTIONS: OnboardingLanguageOption[] = [
  { value: 'zh-CN', labelKey: 'Simplified Chinese' },
  { value: 'en', labelKey: 'English' },
];

/** 语言步骤属性 */
interface LanguageStepProps {
  /** 当前语言 */
  locale: AppLocale;
  /** 当前操作状态 */
  action: OnboardingAction;
  /** 是否保存失败 */
  failed: boolean;
  /** 切换语言 */
  onChangeLocale: (locale: AppLocale) => void;
  /** 返回免责声明 */
  onBack: () => void;
  /** 提交同意 */
  onSubmit: () => void;
}

/**
 * 语言选择步骤
 * @param props 组件属性
 * @returns 语言选择内容
 */
export const LanguageStep: React.FC<LanguageStepProps> = (
  props: LanguageStepProps,
) => {
  // 组件属性
  const { locale, action, failed, onChangeLocale, onBack, onSubmit } = props;
  // 国际化上下文
  const { t } = useI18n();
  // 是否正在处理
  const busy = action !== null;

  return (
    <Card>
      <Header>
        <StepLabel>{t('Step {0} of {1}', { '0': 2, '1': 2 })}</StepLabel>
        <Title id="download-onboarding-title">{t('Choose your language')}</Title>
        <Description>
          {t(
            'The interface language is saved for the download center and can be changed later.',
          )}
        </Description>
      </Header>
      <LanguageGrid role="group" aria-label={t('Language')}>
        {LANGUAGE_OPTIONS.map((option) => {
          // 是否选中
          const selected = option.value === locale;
          return (
            <LanguageOption
              key={option.value}
              type="button"
              $selected={selected}
              aria-pressed={selected}
              disabled={busy}
              onClick={() => onChangeLocale(option.value)}
            >
              <LanguageName>{t(option.labelKey)}</LanguageName>
              <LanguageCode>{option.value}</LanguageCode>
            </LanguageOption>
          );
        })}
      </LanguageGrid>
      {failed ? (
        <ErrorText role="alert">
          {t(
            'The choice could not be saved. Check local storage and try again.',
          )}
        </ErrorText>
      ) : null}
      <Footer>
        <DownloaderButton
          variant="ghost"
          size="md"
          disabled={busy}
          onClick={onBack}
        >
          {t('Back')}
        </DownloaderButton>
        <DownloaderButton
          variant="primary"
          size="md"
          loading={action === 'accept'}
          disabled={busy}
          onClick={onSubmit}
        >
          {failed ? t('Retry') : t('Agree and start')}
        </DownloaderButton>
      </Footer>
    </Card>
  );
};
