import React from 'react';
import { DownloaderButton } from '../../components/ui/Button';
import { useI18n } from '../../i18n';
import type { OnboardingAction } from '../types';
import {
  Card,
  Clause,
  ClauseList,
  Description,
  Footer,
  Header,
  StepLabel,
  Title,
} from './styles';

/** 免责声明步骤属性 */
interface DisclaimerStepProps {
  /** 当前操作状态 */
  action: OnboardingAction;
  /** 进入语言步骤 */
  onContinue: () => void;
  /** 拒绝并关闭下载中心 */
  onDecline: () => void;
}

/**
 * 免责声明步骤
 * @param props 组件属性
 * @returns 免责声明内容
 */
export const DisclaimerStep: React.FC<DisclaimerStepProps> = (
  props: DisclaimerStepProps,
) => {
  // 组件属性
  const { action, onContinue, onDecline } = props;
  // 国际化上下文
  const { t } = useI18n();
  // 是否正在处理
  const busy = action !== null;

  return (
    <Card>
      <Header>
        <StepLabel>{t('Step {0} of {1}', { '0': 1, '1': 2 })}</StepLabel>
        <Title id="download-onboarding-title">{t('Usage notice')}</Title>
        <Description>
          {t(
            'Read this notice before using the download center. You can close this window if you do not agree; the app will keep running.',
          )}
        </Description>
      </Header>
      <ClauseList>
        <Clause>
          {t(
            'The download center only manages downloads you start. You are responsible for the content you download and must follow applicable laws and the terms of the sites you access.',
          )}
        </Clause>
        <Clause>
          {t(
            'Download tasks, files, and connection settings stay on this device. The app does not upload your downloaded files.',
          )}
        </Clause>
        <Clause>
          {t(
            'Make sure you have the rights to the content you download or share. The app does not review the legality of third-party content.',
          )}
        </Clause>
      </ClauseList>
      <Footer>
        <DownloaderButton
          variant="ghost"
          size="md"
          loading={action === 'decline'}
          disabled={busy}
          onClick={onDecline}
        >
          {t('Decline')}
        </DownloaderButton>
        <DownloaderButton
          variant="primary"
          size="md"
          disabled={busy}
          onClick={onContinue}
        >
          {t('Continue')}
        </DownloaderButton>
      </Footer>
    </Card>
  );
};
