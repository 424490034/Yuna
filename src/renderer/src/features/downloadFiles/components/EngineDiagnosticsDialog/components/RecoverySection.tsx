import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../ui/Button';
import { ActionHint, ActionRow, Section, SectionTitle } from '../styles';
import type { RecoveryAction, RecoveryActionItem } from '../types';

/** 恢复操作区属性 */
interface RecoverySectionProps {
  /** 恢复按钮 */
  actions: RecoveryActionItem[];
  /** 是否正在复制报告 */
  copying: boolean;
  /** 是否有恢复动作执行中 */
  actionBusy: boolean;
  /** 选择恢复动作 */
  onAction: (action: RecoveryAction) => void;
  /** 复制诊断报告 */
  onCopy: () => void;
}

/**
 * 渲染引擎恢复操作区
 * @param props 操作属性
 * @returns 恢复操作区
 */
export const RecoverySection: React.FC<RecoverySectionProps> = ({
  actions,
  copying,
  actionBusy,
  onAction,
  onCopy,
}: RecoverySectionProps) => (
  <Section>
    <SectionTitle>{t('Engine')}</SectionTitle>
    <ActionRow>
      {actions.map((action) => (
        <DownloaderButton
          key={action.key}
          size="sm"
          variant={action.key === 'forceStop' ? 'destructive' : 'outline'}
          loading={action.loading}
          disabled={action.disabled}
          aria-busy={action.loading}
          onClick={() => onAction(action.key)}
        >
          {action.label}
        </DownloaderButton>
      ))}
      <DownloaderButton
        size="sm"
        variant="outline"
        loading={copying}
        disabled={actionBusy}
        aria-busy={copying}
        onClick={onCopy}
      >
        {t('Copy diagnostics report')}
      </DownloaderButton>
    </ActionRow>
    <ActionHint>
      {t(
        'Recovery actions may restart or stop the engine and interrupt active downloads.',
      )}
    </ActionHint>
  </Section>
);
