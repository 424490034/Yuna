import { localized, t } from '../../../i18n';
import React from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { StatusPill } from '../../../components/ui/Feedback';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderTheme } from '../../../styles/tokens';
import type {
  TaskActionResultItem,
  TaskActionResultStatus,
} from '../utils/taskActionFeedback';

/** 结果列表 */
const ResultList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 320px;
  overflow: auto;
`;

/** 结果行 */
const ResultRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 任务名称 */
const ResultName = styled.span`
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 结果说明 */
const ResultMessage = styled.span`
  min-width: 0;
  flex-shrink: 0;
  max-width: 55%;
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 底部操作 */
const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
`;

/** 状态文案 */
const STATUS_TEXT: Record<TaskActionResultStatus, string> = localized({
  success: "Success",
  skipped: "Skip",
  failed: "Failed",
});

/** 状态色调 */
const STATUS_TONE: Record<
  TaskActionResultStatus,
  'completed' | 'neutral' | 'error'
> = {
  success: 'completed',
  skipped: 'neutral',
  failed: 'error',
};

/** 批量结果对话框属性 */
export interface TaskBatchResultDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 标题 */
  title: string;
  /** 逐项结果 */
  items: TaskActionResultItem[];
  /** 关闭回调 */
  onClose: () => void;
}

/**
 * 批量操作结果对话框
 * 展示逐项执行结果与失败原因
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const TaskBatchResultDialog: React.FC<TaskBatchResultDialogProps> = ({
  open,
  title,
  items,
  onClose,
}: TaskBatchResultDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <Modal
      open={open}
      title={title}
      width="min(560px, calc(100% - 32px))"
      centered
      destroyOnHidden
      className="dl-batch-result-modal"
      getContainer={() =>
        containerId
          ? ((document.getElementById(containerId) as HTMLElement) ??
            document.body)
          : document.body
      }
      onCancel={onClose}
      footer={null}
    >
      <ResultList>
        {items.map((item) => (
          <ResultRow key={item.key}>
            <StatusPill $tone={STATUS_TONE[item.status]} $compact>
              {STATUS_TEXT[item.status]}
            </StatusPill>
            <ResultName title={item.name}>{item.name}</ResultName>
            <ResultMessage title={item.message}>{item.message}</ResultMessage>
          </ResultRow>
        ))}
      </ResultList>
      <Footer>
        <DownloaderButton size="sm" variant="outline" onClick={onClose}>
          {t("Close")}
        </DownloaderButton>
      </Footer>
    </Modal>
  );
};
