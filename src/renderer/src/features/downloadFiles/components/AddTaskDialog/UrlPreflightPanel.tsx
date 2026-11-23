import { t } from '../../i18n';
import React from 'react';
import { DownloaderButton } from '../ui/Button';
import {
  PreflightActions,
  PreflightCard,
  PreflightConflict,
  PreflightConflictText,
  PreflightField,
  PreflightHeader,
  PreflightInput,
  PreflightLine,
  PreflightMeta,
  PreflightMetaRow,
  PreflightPanel,
  PreflightSource,
} from './styles';
import type { UrlPreflightEntry } from './preflightModel';
import type { LocalConflictChoice } from './submission';

/** 预检面板属性 */
export interface UrlPreflightPanelProps {
  /** 逐条预检状态 */
  entries: UrlPreflightEntry[];
  /** 是否禁用 */
  disabled?: boolean;
  /** 修改最终文件名 */
  onFilenameChange: (url: string, value: string) => void;
  /** 选择冲突处理方式 */
  onConflictAction: (url: string, action: LocalConflictChoice) => void;
}

/** 预检错误码对应文案 */
const PREFLIGHT_ERROR_MESSAGES: Record<string, string> = {
  INVALID_URL: 'Invalid download link',
  UNSUPPORTED_SCHEME: 'Preflight supports HTTP/HTTPS links only',
  CREDENTIALS_DENIED: 'Links with credentials are not preflighted',
  PRIVATE_URL: 'Private network links are not preflighted',
  REQUEST_TIMEOUT: 'Preflight request timed out',
  HEAD_FAILED: 'Preflight request failed',
  RANGE_FAILED: 'Preflight request failed',
  DIRECTORY_REQUIRED: 'Select a target directory to preview file conflicts',
  DIRECTORY_INVALID: 'The target directory is invalid',
  DIRECTORY_NOT_ABSOLUTE: 'The target directory must be an absolute path',
  DIRECTORY_NOT_ALLOWED: 'The target directory is not allowed',
};

/**
 * 格式化文件大小
 * @param bytes 字节数
 * @returns 展示文本
 */
const formatSize = (bytes: number | undefined): string => {
  if (bytes === undefined) {
    return t('Unknown size');
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[index]}`;
};

/**
 * 读取预检错误文案
 * @param code 错误码
 * @param fallback 兜底文案
 * @returns 展示文案
 */
const resolveErrorMessage = (
  code: string | undefined,
  fallback: string | undefined,
): string => {
  if (code && PREFLIGHT_ERROR_MESSAGES[code]) {
    return t(PREFLIGHT_ERROR_MESSAGES[code]);
  }
  if (code?.startsWith('HTTP_')) {
    return t('The server returned an unexpected status');
  }
  return fallback ? t('Preflight unavailable') : '';
};

/**
 * 直链预检结果面板
 * 展示大小、类型、来源文件名、最终地址与同名冲突处理
 * @param props 面板属性
 * @returns 面板元素
 */
export const UrlPreflightPanel: React.FC<UrlPreflightPanelProps> = ({
  entries,
  disabled,
  onFilenameChange,
  onConflictAction,
}: UrlPreflightPanelProps) => {
  if (entries.length === 0) {
    return null;
  }
  return (
    <PreflightPanel>
      {entries.map((entry) => {
        const result = entry.result;
        const conflict = result?.conflict ?? null;
        const action = entry.action ?? (conflict ? 'rename' : null);
        const errorText = entry.error
          ? t('Preflight unavailable')
          : resolveErrorMessage(result?.errorCode, result?.errorMessage);
        return (
          <PreflightCard
            key={`${entry.line}:${entry.url}`}
            $dimmed={action === 'skip'}
          >
            <PreflightHeader>
              <PreflightLine>{t('Line {0}', { '0': entry.line + 1 })}</PreflightLine>
              {entry.loading ? (
                <span>{t('Checking link metadata...')}</span>
              ) : result?.status === 'ok' ? (
                <span>{t('Preflight complete')}</span>
              ) : (
                <span>{errorText || t('Preflight unavailable')}</span>
              )}
            </PreflightHeader>
            <PreflightMetaRow>
              <PreflightMeta>{t('Size: {0}', { '0': formatSize(result?.contentLength) })}</PreflightMeta>
              <PreflightMeta>{t('Type: {0}', { '0': result?.contentType || t('Unknown type') })}</PreflightMeta>
            </PreflightMetaRow>
            <PreflightSource title={result?.finalUrl || entry.url}>
              {t('Final URL: {0}', { '0': result?.finalUrl || entry.url })}
            </PreflightSource>
            {!entry.loading && result?.status === 'ok' && errorText ? (
              <PreflightSource>{errorText}</PreflightSource>
            ) : null}
            <PreflightSource title={result?.sourceFilename || ''}>
              {t('Source filename: {0}', {
                '0': result?.sourceFilename || t('Not provided'),
              })}
            </PreflightSource>
            <PreflightField>
              {t('Final filename')}
              <PreflightInput
                value={entry.filename}
                disabled={disabled || entry.loading}
                aria-label={t('Final filename')}
                onChange={(event) =>
                  onFilenameChange(entry.url, event.target.value)
                }
              />
            </PreflightField>
            {conflict ? (
              <PreflightConflict>
                <PreflightConflictText title={conflict.existingPath}>
                  {t('A file with the same name already exists: {0}', {
                    '0': conflict.existingPath,
                  })}
                </PreflightConflictText>
                <PreflightActions>
                  <DownloaderButton
                    size="xs"
                    variant={action === 'rename' ? 'primary' : 'outline'}
                    disabled={disabled}
                    onClick={() => onConflictAction(entry.url, 'rename')}
                  >
                    {t('Auto rename to {0}', {
                      '0': conflict.suggestedFilename,
                    })}
                  </DownloaderButton>
                  <DownloaderButton
                    size="xs"
                    variant={action === 'overwrite' ? 'primary' : 'outline'}
                    disabled={disabled}
                    onClick={() => onConflictAction(entry.url, 'overwrite')}
                  >
                    {t('Overwrite')}
                  </DownloaderButton>
                  <DownloaderButton
                    size="xs"
                    variant={action === 'skip' ? 'primary' : 'outline'}
                    disabled={disabled}
                    onClick={() => onConflictAction(entry.url, 'skip')}
                  >
                    {t('Skip')}
                  </DownloaderButton>
                </PreflightActions>
              </PreflightConflict>
            ) : null}
          </PreflightCard>
        );
      })}
    </PreflightPanel>
  );
};
