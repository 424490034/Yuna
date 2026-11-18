import { t } from '../../../i18n';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import styled from 'styled-components';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  DownloaderInput,
  DownloaderSwitch,
} from '../../../components/ui/Form';
import { useMessage } from '../../../../../hooks/useMessage';
import { useSaveEnginePersistence } from '../../../../../apis/aria2/advanced';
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

/** 历史记录上限最小值 */
const MIN_HISTORY_LIMIT = -1;
/** 历史记录上限最大值 */
const MAX_HISTORY_LIMIT = 1_000_000;

/** 错误提示 */
const ErrorHint = styled(RowHint)`
  color: var(--dl-destructive);
`;

/** 持久化信息 */
export interface EnginePersistenceView {
  /** 是否启用 */
  enabled: boolean;
  /** 历史记录上限 */
  historyLimit: number;
  /** 是否支持 */
  supported: boolean;
  /** 数据库路径 */
  dbPath: string;
}

/** 持久化面板属性 */
export interface EnginePersistenceSectionProps {
  /** 持久化信息 */
  persistence: EnginePersistenceView;
  /** 保存后的刷新回调 */
  onSaved: () => Promise<void>;
}

/**
 * 解析历史记录上限输入
 * @param raw 输入文本
 * @returns 合法整数，非法时返回 null
 */
export const parseHistoryLimitInput = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return null;
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return null;
  }
  if (value < MIN_HISTORY_LIMIT || value > MAX_HISTORY_LIMIT) {
    return null;
  }
  return value;
};

/**
 * 引擎持久化设置
 * 控制 sqlite3 持久化与历史记录保留上限
 */
export const EnginePersistenceSection: React.FC<
  EnginePersistenceSectionProps
> = ({ persistence, onSaved }: EnginePersistenceSectionProps) => {
  const message = useMessage();
  const [, savePersistence] = useSaveEnginePersistence();
  const [enabled, setEnabled] = useState(persistence.enabled);
  const [historyLimit, setHistoryLimit] = useState(
    String(persistence.historyLimit),
  );
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // 同步后端最新设置
  useEffect(() => {
    setEnabled(persistence.enabled);
    setHistoryLimit(String(persistence.historyLimit));
  }, [persistence.enabled, persistence.historyLimit]);

  /** 解析后的历史记录上限 */
  const parsedHistoryLimit = useMemo(
    () => parseHistoryLimitInput(historyLimit),
    [historyLimit],
  );

  /** 是否有变更 */
  const dirty =
    parsedHistoryLimit !== null &&
    (enabled !== persistence.enabled ||
      parsedHistoryLimit !== persistence.historyLimit);

  /** 输入是否非法 */
  const invalid = parsedHistoryLimit === null;

  /** 打开保存确认 */
  const handleSave = useCallback(() => {
    if (!dirty || invalid) {
      return;
    }
    setConfirmOpen(true);
  }, [dirty, invalid]);

  /** 确认保存 */
  const handleConfirm = useCallback(async (): Promise<void> => {
    if (parsedHistoryLimit === null) {
      return;
    }
    setSaving(true);
    try {
      await savePersistence({
        data: { enabled, historyLimit: parsedHistoryLimit },
      });
      setConfirmOpen(false);
      message.success(t('Persistence settings saved'));
      await onSaved();
    } catch (error) {
      message.error(
        error instanceof Error
          ? error.message
          : t('Failed to save persistence settings'),
      );
    } finally {
      setSaving(false);
    }
  }, [enabled, message, onSaved, parsedHistoryLimit, savePersistence]);

  return (
    <PanelSection>
      <PanelTitle>{t('Session persistence')}</PanelTitle>
      <Row>
        <RowText>
          <RowLabel>{t('SQLite persistence')}</RowLabel>
          <RowHint>
            {t(
              'Store the download session in the SQLite database for faster recovery after restarts.',
            )}
          </RowHint>
          {!persistence.supported ? (
            <RowHint>{t('Current engine does not support SQLite persistence.')}</RowHint>
          ) : null}
        </RowText>
        <ControlColumn>
          <DownloaderSwitch
            checked={enabled}
            disabled={!persistence.supported}
            ariaLabel={t('SQLite persistence')}
            onChange={setEnabled}
          />
        </ControlColumn>
      </Row>
      <Row>
        <RowText>
          <RowLabel>{t('History retention')}</RowLabel>
          <RowHint>
            {t(
              'Number of history records to keep. -1 means unlimited, 0 keeps no history.',
            )}
          </RowHint>
          {invalid ? (
            <ErrorHint>
              {t(
                'History retention must be an integer between -1 and 1,000,000.',
              )}
            </ErrorHint>
          ) : null}
        </RowText>
        <ControlColumn>
          <DownloaderInput
            type="number"
            min={MIN_HISTORY_LIMIT}
            max={MAX_HISTORY_LIMIT}
            step={1}
            disabled={!persistence.supported}
            invalid={invalid}
            value={historyLimit}
            onChange={(event) => setHistoryLimit(event.target.value)}
          />
        </ControlColumn>
      </Row>
      <StatusCard>
        <StatusLine>
          <span>{t('Database path')}</span>
          <span>{persistence.dbPath || '—'}</span>
        </StatusLine>
        <StatusLine>
          <span>{t('Effective mode')}</span>
          <span>
            {persistence.enabled && persistence.supported
              ? 'SQLite'
              : t('Text session')}
          </span>
        </StatusLine>
      </StatusCard>
      <Actions>
        <DownloaderButton
          size="sm"
          variant="primary"
          loading={saving}
          disabled={!dirty || invalid || !persistence.supported}
          onClick={handleSave}
        >
          {t('Save persistence')}
        </DownloaderButton>
      </Actions>
      <ConfirmDialog
        open={confirmOpen}
        title={t('Apply persistence settings')}
        content={t(
          'Saving persistence settings restarts the download engine and interrupts active downloads.',
        )}
        loading={saving}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setConfirmOpen(false)}
      />
    </PanelSection>
  );
};
