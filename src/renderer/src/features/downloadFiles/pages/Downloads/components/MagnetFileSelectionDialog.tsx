import { t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import { useAddTorrentTask } from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderCheckbox } from '../../../components/ui/Form';
import { DownloaderTheme } from '../../../styles/tokens';
import { formatBytes } from '../utils';
import type { MagnetMetadataReadyPayload } from '../../../../../../../main/utils/aria2/task/magnetMetadataTypes';
import type { BtDuplicatePolicy } from '../../../../../../../main/utils/aria2/task/btDuplicatePolicy';

/** 对话框属性 */
export interface MagnetFileSelectionDialogProps {
  /** 待选择会话 */
  session: MagnetMetadataReadyPayload | null;
  /** 关闭回调 */
  onClose: (gid: string) => void;
  /** 成功回调 */
  onConfirmed: (gid: string) => void;
}

/** 请求错误结构 */
interface RequestErrorShape {
  response?: {
    data?: {
      code?: string;
      message?: string;
    };
  };
}

/** 说明区 */
const Description = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 名称 */
const TaskName = styled.span`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-foreground);
  word-break: break-all;
`;

/** 冲突面板 */
const ConflictPanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border: 1px solid var(--dl-destructive);
  border-radius: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-destructive);
`;

/** 冲突操作 */
const ConflictActions = styled.div`
  display: flex;
  gap: 8px;
`;

/** 文件列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 320px;
  min-height: 120px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 文件行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 96px;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 文件名 */
const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 数值 */
const Numeric = styled.span`
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dl-muted-foreground);
`;

/** 工具栏 */
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
`;

/** 统计 */
const Summary = styled.span`
  margin-left: auto;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/**
 * 磁力文件选择对话框
 * 元数据就绪后展示文件列表，确认后替换为正式 BT 任务
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const MagnetFileSelectionDialog: React.FC<
  MagnetFileSelectionDialogProps
> = ({ session, onClose, onConfirmed }: MagnetFileSelectionDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [, addTorrent] = useAddTorrentTask({ torrent: '' });
  const [selected, setSelected] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [conflictMessage, setConflictMessage] = useState('');
  const [remaining, setRemaining] = useState(0);

  // 会话变化时重置选择
  useEffect(() => {
    if (!session) {
      setSelected([]);
      setConflictMessage('');
      return;
    }
    setSelected(session.files.map((file) => file.index));
    setConflictMessage('');
  }, [session]);

  // 倒计时展示，超时由主进程自动处理
  useEffect(() => {
    if (!session) {
      setRemaining(0);
      return;
    }
    const update = () => {
      setRemaining(
        Math.max(0, Math.ceil((session.deadlineAt - Date.now()) / 1000)),
      );
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [session]);

  // 切换单个文件
  const toggleFile = useCallback((index: number) => {
    setSelected((previous) =>
      previous.includes(index)
        ? previous.filter((item) => item !== index)
        : [...previous, index],
    );
  }, []);

  // 全选或取消全选
  const toggleAll = useCallback(() => {
    if (!session) {
      return;
    }
    setSelected((previous) =>
      previous.length === session.files.length
        ? []
        : session.files.map((file) => file.index),
    );
  }, [session]);

  // 已选大小
  const selectedSize = useMemo(() => {
    if (!session) {
      return 0;
    }
    return session.files
      .filter((file) => selected.includes(file.index))
      .reduce((sum, file) => sum + file.length, 0);
  }, [selected, session]);

  // 读取可读错误信息
  const resolveError = useCallback((error: unknown): string => {
    const response = (error as RequestErrorShape).response?.data;
    return response?.message || (error as Error).message || t("Failed to create task");
  }, []);

  // 确认选择
  const handleConfirm = useCallback(
    async (policy: BtDuplicatePolicy) => {
      if (!session || submitting) {
        return;
      }
      if (selected.length === 0) {
        message.error(t("Select at least one file"));
        return;
      }
      setSubmitting(true);
      setConflictMessage('');
      try {
        const response = await addTorrent({
          data: {
            torrent: session.torrentBase64,
            metadataGid: session.gid,
            duplicatePolicy: policy,
            options: {
              dir: session.saveDir,
              'select-file': selected.join(','),
            },
          },
        });
        const gid = response.data?.[0] ?? '';
        message.success(t("Download started"));
        onConfirmed(session.gid);
        if (gid) {
          onClose(session.gid);
        }
      } catch (error) {
        const data = (error as RequestErrorShape).response?.data;
        if (data?.code === 'TORRENT_DUPLICATE_CONFLICT') {
          setConflictMessage(data.message || t("Torrent task conflict"));
        } else {
          message.error(resolveError(error));
        }
      } finally {
        setSubmitting(false);
      }
    },
    [addTorrent, message, onClose, onConfirmed, resolveError, selected, session, submitting],
  );

  // 关闭对话框
  const handleClose = useCallback(() => {
    if (session) {
      onClose(session.gid);
    }
  }, [onClose, session]);

  const allSelected = session
    ? selected.length === session.files.length
    : false;

  const footer = (
    <Footer>
      <DownloaderButton
        size="sm"
        variant="outline"
        disabled={submitting}
        onClick={handleClose}
      >
        {t("Later")}
      </DownloaderButton>
      <DownloaderButton
        size="sm"
        variant="primary"
        loading={submitting}
        disabled={submitting || selected.length === 0}
        onClick={() => void handleConfirm('reuse')}
      >
        {t("Start download")}
      </DownloaderButton>
    </Footer>
  );

  return (
    <Modal
      open={Boolean(session)}
      title={t("Select magnet files")}
      width="min(640px, calc(100% - 32px))"
      centered
      destroyOnHidden
      maskClosable={!submitting}
      closable={!submitting}
      className="dl-magnet-selection-modal"
      getContainer={() =>
        containerId
          ? ((document.getElementById(containerId) as HTMLElement) ??
            document.body)
          : document.body
      }
      onCancel={handleClose}
      footer={footer}
    >
      {session ? (
        <>
          <Description>
            <TaskName title={session.name}>{session.name}</TaskName>
            <span>{t("Save directory:")}{' '}{session.saveDir || '—'}</span>
            <span>
              {t("Metadata is ready; select the files to download.")}
              {remaining > 0
                ? t(" {0} seconds until automatic processing with default settings.", { "0": remaining })
                : t(" Will be processed automatically with default settings.")}
            </span>
          </Description>
          {conflictMessage ? (
            <ConflictPanel>
              <span>{conflictMessage}</span>
              <ConflictActions>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => void handleConfirm('create-copy')}
                >
                  {t("Create copy")}
                </DownloaderButton>
                <DownloaderButton
                  size="xs"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => void handleConfirm('use-existing')}
                >
                  {t("Use existing task")}
                </DownloaderButton>
              </ConflictActions>
            </ConflictPanel>
          ) : null}
          <Toolbar>
            <DownloaderButton
              size="xs"
              variant="outline"
              disabled={submitting}
              onClick={toggleAll}
            >
              {allSelected ? t("Deselect all") : t("Select all")}
            </DownloaderButton>
            <Summary>
              {t("Selected")} {selected.length} / {session.files.length} {t("files ·")}{' '}
              {formatBytes(selectedSize)}
            </Summary>
          </Toolbar>
          <List>
            {session.files.map((file) => (
              <Row key={file.index}>
                <DownloaderCheckbox
                  checked={selected.includes(file.index)}
                  disabled={submitting}
                  ariaLabel={t("Select file {0}", { "0": file.path })}
                  onChange={() => toggleFile(file.index)}
                />
                <FileName title={file.path}>{file.path}</FileName>
                <Numeric>{formatBytes(file.length)}</Numeric>
              </Row>
            ))}
          </List>
        </>
      ) : null}
    </Modal>
  );
};
