/**
 * 导入进度弹窗
 * 批量导入时的进度反馈，支持失败项重试
 */
import React, { useMemo } from 'react';
import { Modal, Button } from 'antd';
import { useRepoImportStore } from '../stores/repoImportStore';
import {
  ProgressDialogContent,
  ProgressBarWrapper,
  ProgressBarFill,
  ProgressText,
  ImportItemList,
  ImportItem,
  ImportItemName,
  ImportItemReason,
  SummaryWrapper,
  SummaryRow,
} from './ImportProgressDialogStyles';

/* 状态图标映射 */
const STATUS_ICONS: Record<string, string> = {
  pending: '⬜',
  importing: '⏳',
  success: '✅',
  skipped: '⏭️',
  failed: '❌',
};

/* 导入进度弹窗Props */
interface ImportProgressDialogProps {
  /* 重试失败项回调 */
  onRetryFailed: () => void;
}

/* 导入进度弹窗组件 */
export const ImportProgressDialog: React.FC<ImportProgressDialogProps> = ({
  onRetryFailed,
}) => {
  const importProgress = useRepoImportStore((s) => s.importProgress);
  const importing = useRepoImportStore((s) => s.importing);

  /* 进度百分比 */
  const percent = useMemo(() => {
    if (!importProgress) {
      return 0;
    }
    return importProgress.total > 0
      ? Math.round((importProgress.current / importProgress.total) * 100)
      : 0;
  }, [importProgress]);

  /* 统计汇总 */
  const summary = useMemo(() => {
    if (!importProgress) {
      return { success: 0, skipped: 0, failed: 0 };
    }
    return importProgress.items.reduce(
      (acc, item) => {
        if (item.status === 'success') {
          acc.success++;
        } else if (item.status === 'skipped') {
          acc.skipped++;
        } else if (item.status === 'failed') {
          acc.failed++;
        }
        return acc;
      },
      { success: 0, skipped: 0, failed: 0 },
    );
  }, [importProgress]);

  /* 是否导入完成 */
  const isComplete = !importing && importProgress !== null;

  /* 是否有失败项可重试 */
  const hasFailedItems = useMemo(() => {
    if (!importProgress) {
      return false;
    }
    return importProgress.items.some((item) => item.status === 'failed');
  }, [importProgress]);

  if (!importProgress) {
    return null;
  }

  return (
    <Modal
      title={isComplete ? '导入完成' : '正在导入角色...'}
      open={true}
      closable={isComplete}
      maskClosable={false}
      footer={isComplete ? undefined : null}
      width={420}
      centered
    >
      <ProgressDialogContent role="status" aria-live="polite">
        {/* 进度条 */}
        <ProgressBarWrapper
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`导入进度 ${percent}%`}
        >
          <ProgressBarFill $percent={percent} $importing={importing} />
        </ProgressBarWrapper>

        {/* 进度文本 */}
        <ProgressText>
          <span>{percent}%</span>
          <span>
            {importProgress.current}/{importProgress.total}
          </span>
        </ProgressText>

        {/* 逐项列表 */}
        <ImportItemList>
          {importProgress.items.map((item, index) => (
            <ImportItem key={index} $status={item.status} $index={index}>
              <span>{STATUS_ICONS[item.status] || '⬜'}</span>
              <ImportItemName>{item.name}</ImportItemName>
              {item.reason && (
                <ImportItemReason>{item.reason}</ImportItemReason>
              )}
            </ImportItem>
          ))}
        </ImportItemList>

        {/* 完成后汇总 */}
        {isComplete && (
          <SummaryWrapper>
            {summary.success > 0 && (
              <SummaryRow $type="success">
                ✅ 成功导入: {summary.success} 个角色
              </SummaryRow>
            )}
            {summary.skipped > 0 && (
              <SummaryRow $type="skipped">
                ⏭️ 跳过: {summary.skipped} 个
              </SummaryRow>
            )}
            {summary.failed > 0 && (
              <SummaryRow $type="failed">
                ❌ 失败: {summary.failed} 个
              </SummaryRow>
            )}
            {/* 重试按钮 */}
            {hasFailedItems && (
              <Button onClick={onRetryFailed} disabled={importing}>
                重试失败项
              </Button>
            )}
          </SummaryWrapper>
        )}
      </ProgressDialogContent>
    </Modal>
  );
};
