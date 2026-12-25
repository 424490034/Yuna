/**
 * imatrix 生成窗口：选择模型与校准文本，启动 llama-imatrix 并轮询状态。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select } from 'antd';
import { StopOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmImatrixStatus,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 表单行
const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 状态展示
const StatusText = styled.div`
  margin-top: 12px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 空模型提示
const Notice = styled.div`
  margin-top: 16px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 操作按钮行
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// imatrix 窗口属性
interface ImatrixDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// imatrix 生成窗口
export function ImatrixDialog(props: ImatrixDialogProps): ReactElement {
  // 界面翻译
  const t = useLocalLlmT();
  // 可选模型
  const modelOptions = useMemo(
    () =>
      props.snapshot.models.map((model) => ({
        value: model.id,
        label: `${model.displayName}${model.quantization ? ` · ${model.quantization}` : ''}`,
      })),
    [props.snapshot.models],
  );
  // 选中的模型
  const [modelId, setModelId] = useState('');
  // 校准文本路径
  const [textPath, setTextPath] = useState('');
  // 线程数
  const [threads, setThreads] = useState<number | null>(null);
  // chunk 上限
  const [chunks, setChunks] = useState<number | null>(null);
  // 当前任务
  const [task, setTask] = useState<LocalLlmImatrixStatus | null>(null);
  // 启动中
  const [loading, setLoading] = useState(false);
  // 启动失败
  const [failed, setFailed] = useState(false);
  // 取消请求中
  const [cancelLoading, setCancelLoading] = useState(false);

  // 当前模型 ID
  const selectedModelId = modelId || modelOptions[0]?.value || '';
  // 是否运行中
  const running = task?.state === 'running';

  // 弹窗上一次打开状态
  const prevOpenRef = useRef(false);
  // 打开时重置并选模型（运行中任务重开时保留任务句柄）
  useEffect(() => {
    const justOpened = props.open && !prevOpenRef.current;
    prevOpenRef.current = props.open;
    if (!justOpened) return;
    setTask((prev) => (prev && prev.state === 'running' ? prev : null));
    setFailed(false);
    setModelId((prev) => (prev && modelOptions.some((o) => o.value === prev) ? prev : (modelOptions[0]?.value ?? '')));
  }, [modelOptions, props.open]);

  // 轮询任务状态
  useEffect(() => {
    if (!props.open || !task || task.state !== 'running') {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getImatrixStatus(task.taskId)
        .then(setTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [props.open, task]);

  // 启动 imatrix 生成
  const handleStart = useCallback(async () => {
    if (!selectedModelId || !textPath.trim() || loading || running) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      setTask(
        await localLlmApi.generateImatrix({
          modelId: selectedModelId,
          textPath: textPath.trim(),
          ...(threads !== null ? { threads } : {}),
          ...(chunks !== null ? { chunks } : {}),
        }),
      );
    } catch {
      setFailed(true);
      setTask(null);
    } finally {
      setLoading(false);
    }
  }, [chunks, loading, running, selectedModelId, textPath, threads]);

  // 取消任务
  const handleCancel = useCallback(async () => {
    if (!task || task.state !== 'running' || cancelLoading) {
      return;
    }
    setCancelLoading(true);
    try {
      setTask(await localLlmApi.cancelImatrix(task.taskId));
    } catch {
      setFailed(true);
    } finally {
      setCancelLoading(false);
    }
  }, [cancelLoading, task]);

  return (
    <Modal
      rootClassName="local-llm-modal"
      open={props.open}
      title={t('llm.生成 imatrix')}
      footer={null}
      width={640}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {modelOptions.length === 0 ? (
        <Notice>{t('llm.当前没有可用的模型。')}</Notice>
      ) : (
        <>
          <FieldRow>
            <span>{t('llm.源模型')}</span>
            <Select
              value={selectedModelId}
              options={modelOptions}
              onChange={setModelId}
              disabled={loading || running}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.校准文本文件路径')}</span>
            <Input
              value={textPath}
              placeholder={t('llm.例如 C:\\\\path\\\\calibration.txt')}
              disabled={loading || running}
              onChange={(event) => setTextPath(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.线程数（留空使用工具默认）')}</span>
            <InputNumber
              min={1}
              max={128}
              value={threads}
              disabled={loading || running}
              onChange={setThreads}
            />
          </FieldRow>
          <FieldRow>
            <span>{t('llm.最多处理 chunk 数（留空不限）')}</span>
            <InputNumber
              min={1}
              max={10000}
              value={chunks}
              disabled={loading || running}
              onChange={setChunks}
            />
          </FieldRow>
          <ActionRow>
            <Button
              type="primary"
              loading={loading}
              disabled={loading || running || !selectedModelId || !textPath.trim()}
              onClick={() => {
                void handleStart();
              }}
            >
              {t('llm.开始生成')}
            </Button>
            {running ? (
              <Button
                icon={<StopOutlined />}
                loading={cancelLoading}
                disabled={cancelLoading}
                onClick={() => {
                  void handleCancel();
                }}
              >
                {t('llm.取消生成')}
              </Button>
            ) : null}
          </ActionRow>
          {failed ? <StatusText>{t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE)}</StatusText> : null}
          {task ? (
            <StatusText>
              {task.state === 'running'
                ? t('llm.正在生成 imatrix…')
                : task.state === 'done'
                  ? t('llm.生成完成：{{p0}}', { p0: task.outputPath ?? t('llm.输出文件') })
                  : task.state === 'cancelled'
                    ? t('llm.imatrix 生成已取消。')
                    : t('llm.生成失败：{{p0}}', { p0: task.error ?? t('llm.未知错误') })}
            </StatusText>
          ) : null}
        </>
      )}
    </Modal>
  );
}
