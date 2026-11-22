import { t } from '../../../i18n';
import React, { useCallback, useState } from 'react';
import styled from 'styled-components';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderTheme } from '../../../styles/tokens';
import { useMessage } from '../../../../../hooks/useMessage';
import { copyText } from '../../../../../utils/copy';
import {
  useResetRpcSecret,
  useRevealRpcSecret,
} from '../../../../../apis/aria2/advanced';
import {
  Actions,
  ControlColumn,
  PanelSection,
  PanelTitle,
  Row,
  RowHint,
  RowLabel,
  RowText,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 密钥明文展示块 */
const SecretValue = styled.code`
  display: block;
  max-width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-secondary);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  word-break: break-all;
`;

/** RPC 密钥面板属性 */
export interface RpcSecretSectionProps {
  /** 是否已配置 */
  configured: boolean;
  /** 掩码文本 */
  masked: string;
  /** 密钥重置后的刷新回调 */
  onChanged: () => Promise<void>;
}

/**
 * RPC 密钥设置
 * 默认仅展示掩码，查看与重置均为显式操作
 */
export const RpcSecretSection: React.FC<RpcSecretSectionProps> = ({
  configured,
  masked,
  onChanged,
}: RpcSecretSectionProps) => {
  const message = useMessage();
  const [, revealRequest] = useRevealRpcSecret();
  const [, resetRequest] = useResetRpcSecret();
  const [revealed, setRevealed] = useState('');
  const [revealing, setRevealing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  /** 查看密钥明文 */
  const handleReveal = useCallback(async (): Promise<void> => {
    if (revealing) {
      return;
    }
    setRevealing(true);
    try {
      const response = await revealRequest();
      setRevealed(response?.data?.secret ?? '');
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : t('Failed to reveal RPC secret'),
      );
    } finally {
      setRevealing(false);
    }
  }, [message, revealRequest, revealing]);

  /** 隐藏密钥明文 */
  const handleHide = useCallback(() => {
    setRevealed('');
  }, []);

  /** 复制密钥明文 */
  const handleCopy = useCallback(() => {
    if (!revealed) {
      return;
    }
    copyText(revealed);
    message.success(t('Secret copied'));
  }, [message, revealed]);

  /** 打开重置确认 */
  const handleResetConfirmOpen = useCallback(() => {
    setResetConfirmOpen(true);
  }, []);

  /** 确认重置密钥 */
  const handleResetConfirm = useCallback(async (): Promise<void> => {
    setResetting(true);
    try {
      await resetRequest();
      setRevealed('');
      setResetConfirmOpen(false);
      message.success(t('RPC secret regenerated'));
      await onChanged();
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : t('Failed to regenerate RPC secret'),
      );
    } finally {
      setResetting(false);
    }
  }, [message, onChanged, resetRequest]);

  return (
    <PanelSection>
      <PanelTitle>{t('Engine RPC secret')}</PanelTitle>
      <Row>
        <RowText>
          <RowLabel>{t('RPC secret')}</RowLabel>
          <RowHint>
            {t(
              'Used by the download engine RPC endpoint. Keep it private and share it only with trusted clients.',
            )}
          </RowHint>
        </RowText>
        <ControlColumn>
          <StatusCard>
            <StatusLine>
              <span>{t('Status')}</span>
              <span>
                {configured
                  ? t('Secret configured')
                  : t('Secret not configured')}
              </span>
            </StatusLine>
            <StatusLine>
              <span>{t('Masked value')}</span>
              <span>{configured ? masked : '—'}</span>
            </StatusLine>
            {revealed ? (
              <SecretValue data-testid="rpc-secret-value">
                {revealed}
              </SecretValue>
            ) : null}
          </StatusCard>
          <Actions>
            {revealed ? (
              <>
                <DownloaderButton
                  size="sm"
                  variant="outline"
                  onClick={handleCopy}
                >
                  {t('Copy secret')}
                </DownloaderButton>
                <DownloaderButton
                  size="sm"
                  variant="ghost"
                  onClick={handleHide}
                >
                  {t('Hide')}
                </DownloaderButton>
              </>
            ) : (
              <DownloaderButton
                size="sm"
                variant="outline"
                loading={revealing}
                disabled={!configured}
                onClick={() => void handleReveal()}
              >
                {t('Reveal')}
              </DownloaderButton>
            )}
            <DownloaderButton
              size="sm"
              variant="destructive"
              loading={resetting}
              onClick={handleResetConfirmOpen}
            >
              {configured ? t('Regenerate secret') : t('Generate secret')}
            </DownloaderButton>
          </Actions>
        </ControlColumn>
      </Row>
      <ConfirmDialog
        open={resetConfirmOpen}
        title={t('Regenerate RPC secret')}
        content={t(
          'Regenerating the RPC secret restarts the download engine and interrupts active downloads.',
        )}
        danger
        loading={resetting}
        onConfirm={() => void handleResetConfirm()}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </PanelSection>
  );
};
