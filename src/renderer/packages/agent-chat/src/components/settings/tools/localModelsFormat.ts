// info 本地模型下载度量格式化
// info 提供字节、速率与剩余时间的人类可读文案

import type { TFunction } from '../../../i18n/types';

/** 格式化字节数为 MB/GB 文案 */
export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const mb = bytes / 1024 / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

/** 格式化速率为 MB/s 或 KB/s */
export function formatSpeed(bytesPerSecond: number | undefined): string {
  if (bytesPerSecond === undefined || bytesPerSecond <= 0) return '—';
  const kb = bytesPerSecond / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB/s`;
  return `${(kb / 1024).toFixed(1)} MB/s`;
}

/** 格式化剩余秒数为分钟/秒 */
export function formatEta(seconds: number | undefined, t: TFunction): string {
  if (seconds === undefined || seconds < 0) return '—';
  if (seconds < 60) return t('settings.localModels.etaSeconds', { count: Math.round(seconds) });
  const minutes = Math.round(seconds / 60);
  return t('settings.localModels.etaMinutes', { count: minutes });
}
