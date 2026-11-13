import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Form, Modal } from 'antd';
import styled from 'styled-components';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import {
  useCancelBtStorageOperation,
  useGetBtStorageOperation,
  useStartBtStorage,
} from '../../../../../apis/aria2/task';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderProgress } from '../../../components/ui/Feedback';
import { DownloaderInput, DownloaderSwitch } from '../../../components/ui/Form';
import { DirectoryInput } from '../../../components/AddTaskDialog/DirectoryInput';
import { DownloaderTheme } from '../../../styles/tokens';
import type {
  BtStorageMode,
  BtStorageOperationSnapshot,
} from '../../../../../../../main/utils/aria2/types/btStorage';
import type { DownloadTaskView } from '../types';

export type { BtStorageMode } from '../../../../../../../main/utils/aria2/types/btStorage';

/** 对话框属性 */
export interface BtStorageDialogProps {
  /** 是否显示 */
  open: boolean;
  /** 目标任务 */
  task: DownloadTaskView;
  /** 操作模式 */
  mode: BtStorageMode;
  /** 关闭回调 */
  onClose: () => void;
  /** 刷新数据回调 */
  onSuccess: () => void;
}

/** 表单值 */
interface BtStorageFormValues {
  /** 目标目录 */
  directory?: string;
  /** 目标名称 */
  name?: string;
  /** 完成后是否恢复任务 */
  resume?: boolean;
}

/** 轮询间隔 */
const POLL_INTERVAL = 500;

/** 模式标题 */
const MODE_TITLE: Record<BtStorageMode, string> = {
  move: '移动存储位置',
  locate: '定位文件',
  recheck: '重新校验',
};

/** 模式说明 */
const MODE_DESCRIPTION: Record<BtStorageMode, string> = {
  move: '将任务文件移动到新目录，并同步更新下载引擎中的存储路径。',
  locate: '指定文件实际所在目录，让下载引擎重新关联已有文件。',
  recheck: '对当前目录中的文件重新校验，任务较大时耗时较长。',
};

/** 表单区域 */
const FormArea = styled.div`
  .ant-form-item {
    margin-bottom: 12px;
  }

  .ant-form-item-label > label {
    height: auto;
    font-size: ${DownloaderTheme.fontSize.small};
    color: var(--dl-muted-foreground);
  }
`;

/** 说明文本 */
const Description = styled.p`
  margin: 0 0 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 状态面板 */
const StatusPanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 40%, transparent);
`;

/** 状态标题 */
const StatusHeadline = styled.div`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-foreground);
`;

/** 状态说明 */
const StatusCaption = styled.div<{ $tone?: 'normal' | 'error' }>`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: ${(props) =>
    props.$tone === 'error'
      ? 'var(--dl-destructive)'
      : 'var(--dl-muted-foreground)'};
`;

/** 结果列表 */
const ResultList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 结果行 */
const ResultRow = styled.div`
  display: flex;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
`;

/** 结果标签 */
const ResultLabel = styled.span`
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
`;

/** 结果值 */
const ResultValue = styled.span`
  min-width: 0;
  color: var(--dl-foreground);
  word-break: break-all;
`;

/** 恢复开关属性 */
interface ResumeSwitchProps {
  /** 当前值 */
  value?: boolean;
  /** 值变更 */
  onChange?: (value: boolean) => void;
}

/**
 * 表单恢复开关
 * @param props 开关属性
 * @returns 开关元素
 */
const ResumeSwitch: React.FC<ResumeSwitchProps> = ({
  value,
  onChange,
}: ResumeSwitchProps) => (
  <DownloaderSwitch
    checked={Boolean(value)}
    ariaLabel="操作完成后恢复任务"
    onChange={(checked) => onChange?.(checked)}
  />
);

/** 底部操作区 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/**
 * 推断默认名称
 * @param name 任务名称
 * @returns 名称
 */
const getDefaultName = (name: string) => {
  const segments = name
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .filter(Boolean);
  return segments[segments.length - 1] ?? name;
};

/**
 * 获取阶段文案
 * @param snapshot 操作快照
 * @returns 文案
 */
const getPhaseText = (snapshot: BtStorageOperationSnapshot | null) => {
  if (!snapshot) {
    return '正在启动操作';
  }
  switch (snapshot.phase) {
    case 'checking':
      return '正在校验文件';
    case 'moving':
      return '正在移动文件';
    case 'rebinding':
      return '正在重新绑定任务';
    case 'resuming':
      return '正在恢复任务';
    case 'completed':
      return '操作完成';
    case 'failed':
      return '操作失败';
    case 'cancelling':
      return '正在取消操作';
    case 'cancelled':
      return '操作已取消';
    default:
      return '正在准备操作';
  }
};

/**
 * 获取进度百分比
 * @param snapshot 操作快照
 * @returns 百分比
 */
const getProgress = (snapshot: BtStorageOperationSnapshot | null) => {
  if (!snapshot) {
    return 0;
  }
  if (snapshot.phase === 'checking' && snapshot.totalPieces > 0) {
    return (snapshot.checkedPieces / snapshot.totalPieces) * 100;
  }
  if (snapshot.phase === 'moving' && snapshot.totalFiles > 0) {
    return (snapshot.movedFiles / snapshot.totalFiles) * 100;
  }
  if (snapshot.state === 'success') {
    return 100;
  }
  return 0;
};

/**
 * 获取进度明细
 * @param snapshot 操作快照
 * @returns 明细文案
 */
const getProgressDetail = (snapshot: BtStorageOperationSnapshot | null) => {
  if (!snapshot) {
    return '';
  }
  switch (snapshot.phase) {
    case 'checking':
      return `已校验 ${snapshot.checkedPieces}/${snapshot.totalPieces}`;
    case 'moving':
      return `已移动 ${snapshot.movedFiles}/${snapshot.totalFiles}`;
    case 'rebinding':
      return '正在重新绑定任务';
    case 'resuming':
      return '正在恢复任务';
    case 'cancelling':
      return '正在取消操作';
    default:
      return '';
  }
};

/**
 * 成功结果
 * @param props 快照
 * @returns 结果元素
 */
const SuccessDetail: React.FC<{ snapshot: BtStorageOperationSnapshot }> = ({
  snapshot,
}: {
  snapshot: BtStorageOperationSnapshot;
}) => {
  const verification = snapshot.verification;
  const totalPieces = verification?.totalPieces ?? 0;
  const percent =
    verification && totalPieces > 0
      ? Math.round((verification.checkedPieces / totalPieces) * 100)
      : null;
  const missingFiles = verification?.missingFiles ?? [];
  const invalidFiles = verification?.invalidFiles ?? [];

  return (
    <ResultList>
      <ResultRow>
        <ResultLabel>结果路径</ResultLabel>
        <ResultValue>{snapshot.path || '—'}</ResultValue>
      </ResultRow>
      {verification ? (
        <ResultRow>
          <ResultLabel>校验结果</ResultLabel>
          <ResultValue>
            {verification.complete ? '文件完整' : '文件待补全'}
            {percent === null ? '' : `（${percent}%）`}
          </ResultValue>
        </ResultRow>
      ) : null}
      {missingFiles.length > 0 ? (
        <ResultRow>
          <ResultLabel>缺失文件</ResultLabel>
          <ResultValue>
            {missingFiles.slice(0, 3).join('、')}
            {missingFiles.length > 3 ? ' 等' : ''}
          </ResultValue>
        </ResultRow>
      ) : null}
      {invalidFiles.length > 0 ? (
        <ResultRow>
          <ResultLabel>损坏文件</ResultLabel>
          <ResultValue>
            {invalidFiles.slice(0, 3).join('、')}
            {invalidFiles.length > 3 ? ' 等' : ''}
          </ResultValue>
        </ResultRow>
      ) : null}
      {snapshot.resumeFailed ? (
        <StatusCaption $tone="error">
          任务恢复失败，请手动继续任务。
        </StatusCaption>
      ) : null}
    </ResultList>
  );
};

/**
 * BT 存储操作对话框
 * 处理移动存储位置、定位文件与重新校验
 * @param props 对话框属性
 * @returns 对话框元素
 */
export const BtStorageDialog: React.FC<BtStorageDialogProps> = ({
  open,
  task,
  mode,
  onClose,
  onSuccess,
}: BtStorageDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const messageRef = useRef(message);
  messageRef.current = message;
  const [form] = Form.useForm<BtStorageFormValues>();
  // 提交中
  const [submitting, setSubmitting] = useState(false);
  // 取消中
  const [cancelling, setCancelling] = useState(false);
  // 是否处于操作中
  const [operationActive, setOperationActive] = useState(false);
  // 操作快照
  const [snapshot, setSnapshot] =
    useState<BtStorageOperationSnapshot | null>(null);
  // 操作标识
  const operationIdRef = useRef('');
  // 成功是否已通知
  const successNotifiedRef = useRef(false);
  // 最新成功回调
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;

  const [, startBtStorage] = useStartBtStorage();
  const [, getOperation] = useGetBtStorageOperation();
  const [, cancelOperation] = useCancelBtStorageOperation();

  // 是否需要目录与名称
  const needDirectory = mode !== 'recheck';
  // 是否运行中
  const isRunning = operationActive || snapshot?.state === 'running';
  // 是否允许关闭
  const canClose = !submitting && !cancelling && !isRunning;

  // 拉取一次操作快照
  const requestSnapshot = useCallback(async () => {
    const operationId = operationIdRef.current;
    if (!operationId) {
      return;
    }
    try {
      const response = await getOperation({ data: { operationId } });
      const next = response.data;
      if (!next) {
        return;
      }
      setSnapshot(next);
      if (next.state !== 'running') {
        setOperationActive(false);
        if (next.state === 'success' && !successNotifiedRef.current) {
          successNotifiedRef.current = true;
          onSuccessRef.current();
        }
      }
    } catch (err) {
      setOperationActive(false);
      setSnapshot((previous) =>
        previous
          ? {
              ...previous,
              state: 'error',
              phase: 'failed',
              error: (err as Error).message || '读取操作进度失败',
              updatedAt: Date.now(),
            }
          : null,
      );
      messageRef.current.error(
        (err as Error).message || '读取操作进度失败',
      );
    }
  }, [getOperation]);

  // 定时轮询操作快照
  useEffect(() => {
    if (!operationActive) {
      return;
    }
    if (snapshot && snapshot.state !== 'running') {
      return;
    }
    const timer = window.setTimeout(() => {
      void requestSnapshot();
    }, POLL_INTERVAL);
    return () => {
      window.clearTimeout(timer);
    };
  }, [operationActive, requestSnapshot, snapshot]);

  // 关闭对话框
  const handleClose = useCallback(() => {
    if (canClose) {
      onClose();
    }
  }, [canClose, onClose]);

  // 提交操作
  const handleFinish = useCallback(
    async (values: BtStorageFormValues) => {
      if (submitting) {
        return;
      }
      setSubmitting(true);
      setSnapshot(null);
      successNotifiedRef.current = false;
      try {
        const response = await startBtStorage({
          data: {
            gid: task.id,
            mode,
            directory: needDirectory ? values.directory : undefined,
            name: needDirectory ? values.name : undefined,
            resume: Boolean(values.resume),
          },
        });
        const operationId = response.data?.operationId;
        if (!operationId) {
          throw new Error('未获取到操作标识');
        }
        operationIdRef.current = operationId;
        setOperationActive(true);
        void requestSnapshot();
      } catch (err) {
        messageRef.current.error((err as Error).message || '操作失败');
      } finally {
        setSubmitting(false);
      }
    },
    [mode, needDirectory, requestSnapshot, startBtStorage, submitting, task.id],
  );

  // 表单完成
  const handleFormFinish = useCallback(
    (values: BtStorageFormValues) => {
      void handleFinish(values);
    },
    [handleFinish],
  );

  // 触发表单提交
  const handleSubmit = useCallback(() => {
    void form.submit();
  }, [form]);

  // 取消操作
  const handleCancelOperation = useCallback(async () => {
    const operationId = operationIdRef.current;
    if (!operationId || cancelling) {
      return;
    }
    setCancelling(true);
    try {
      await cancelOperation({ data: { operationId } });
      await requestSnapshot();
    } catch (err) {
      messageRef.current.error((err as Error).message || '取消操作失败');
    } finally {
      setCancelling(false);
    }
  }, [cancelOperation, cancelling, requestSnapshot]);

  // 初始值
  const initialValues = useMemo(
    () => ({
      directory: needDirectory ? task.dir : undefined,
      name: needDirectory ? getDefaultName(task.name) : undefined,
      resume: mode === 'locate' || task.isSeeding || task.status === 'active',
    }),
    [mode, needDirectory, task.dir, task.isSeeding, task.name, task.status],
  );

  // 阶段文案
  const phaseText = useMemo(() => getPhaseText(snapshot), [snapshot]);
  // 进度
  const progress = useMemo(() => getProgress(snapshot), [snapshot]);
  // 进度明细
  const progressDetail = useMemo(
    () => getProgressDetail(snapshot),
    [snapshot],
  );

  // 底部操作
  const footer = useMemo(() => {
    if (isRunning) {
      const cancellable =
        !snapshot ||
        ['prepared', 'checking', 'moving'].includes(snapshot.phase);
      return (
        <Footer>
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={cancelling}
            disabled={
              cancelling ||
              !cancellable ||
              snapshot?.phase === 'cancelling'
            }
            onClick={() => void handleCancelOperation()}
          >
            {cancellable ? '取消操作' : '正在提交'}
          </DownloaderButton>
        </Footer>
      );
    }
    if (snapshot) {
      return (
        <Footer>
          <DownloaderButton size="sm" variant="primary" onClick={handleClose}>
            关闭
          </DownloaderButton>
        </Footer>
      );
    }
    return (
      <Footer>
        <DownloaderButton
          size="sm"
          variant="outline"
          disabled={submitting}
          onClick={handleClose}
        >
          取消
        </DownloaderButton>
        <DownloaderButton
          size="sm"
          variant="primary"
          loading={submitting}
          disabled={submitting}
          onClick={handleSubmit}
        >
          确定
        </DownloaderButton>
      </Footer>
    );
  }, [
    cancelling,
    handleCancelOperation,
    handleClose,
    handleSubmit,
    isRunning,
    snapshot,
    submitting,
  ]);

  return (
    <Modal
      open={open}
      title={MODE_TITLE[mode]}
      width="min(520px, calc(100% - 32px))"
      centered
      destroyOnHidden
      maskClosable={canClose}
      closable={canClose}
      className="dl-bt-storage-modal"
      getContainer={() =>
        containerId
          ? ((document.getElementById(containerId) as HTMLElement) ??
            document.body)
          : document.body
      }
      onCancel={handleClose}
      footer={footer}
    >
      <FormArea>
        <Description>{MODE_DESCRIPTION[mode]}</Description>
        {operationActive || snapshot ? (
          <StatusPanel>
            <StatusHeadline>{phaseText}</StatusHeadline>
            {snapshot?.state === 'running' ? (
              <>
                <DownloaderProgress
                  percent={progress}
                  tone="downloading"
                  ariaLabel="存储操作进度"
                />
                <StatusCaption>{progressDetail}</StatusCaption>
              </>
            ) : null}
            {snapshot?.state === 'success' ? (
              <SuccessDetail snapshot={snapshot} />
            ) : null}
            {snapshot?.state === 'error' ? (
              <StatusCaption $tone="error">
                {snapshot.error || '操作失败'}
              </StatusCaption>
            ) : null}
            {snapshot?.state === 'cancelled' ? (
              <StatusCaption>操作已取消，任务保持原状。</StatusCaption>
            ) : null}
          </StatusPanel>
        ) : (
          <Form
            form={form}
            layout="vertical"
            initialValues={initialValues}
            onFinish={handleFormFinish}
          >
            {needDirectory ? (
              <>
                <Form.Item
                  name="directory"
                  label="存储目录"
                  rules={[{ required: true, message: '请选择存储目录' }]}
                >
                  <DirectoryInput placeholder="选择文件夹" />
                </Form.Item>
                <Form.Item
                  name="name"
                  label="名称"
                  rules={[{ required: true, message: '请输入名称' }]}
                >
                  <DownloaderInput placeholder="输入任务名称" />
                </Form.Item>
              </>
            ) : null}
            <Form.Item name="resume" label="操作完成后恢复任务">
              <ResumeSwitch />
            </Form.Item>
          </Form>
        )}
      </FormArea>
    </Modal>
  );
};
