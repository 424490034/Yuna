/**
 * GGUF 量化任务窗口：选择已扫描模型与目标类型，启动 llama-quantize 并轮询状态。
 */
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Checkbox, Input, InputNumber, Modal, Select } from 'antd';
import { StopOutlined } from '@ant-design/icons';
import {
  LOCAL_LLM_QUANTIZATION_TYPES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmQuantizationType,
  type LocalLlmQuantizeStatus,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../../../../agent-chat/src/utils/yunaPopupContainer';
import { FieldRow, StatusText, Notice, ActionRow } from './quantizeDialogStyled';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 量化窗口属性
interface QuantizeDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 量化任务窗口
export function QuantizeDialog(props: QuantizeDialogProps): ReactElement {
  // 界面翻译
  const t = useLocalLlmT();
  // 可量化模型选项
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
  // 目标量化类型
  const [type, setType] = useState<LocalLlmQuantizationType>('Q4_K_M');
  // 是否允许重新量化
  const [allowRequantize, setAllowRequantize] = useState(false);
  // imatrix 文件路径（可选）
  const [imatrixPath, setImatrixPath] = useState('');
  // 线程数
  const [threads, setThreads] = useState<number | null>(null);
  // 当前任务
  const [task, setTask] = useState<LocalLlmQuantizeStatus | null>(null);
  // 启动中
  const [loading, setLoading] = useState(false);
  // 启动失败
  const [failed, setFailed] = useState(false);
  // 取消请求中
  const [cancelLoading, setCancelLoading] = useState(false);

  // 当前选中的模型 ID
  const selectedModelId = modelId || modelOptions[0]?.value || '';
  // 是否任务进行中
  const running = task?.state === 'running';

  // 弹窗打开状态记录（仅在刚打开时初始化，避免快照推送改变 modelOptions 引用而清掉运行中任务）
  const prevOpenRef = useRef(false);
  // 打开时重置并选择第一个模型（正在运行的任务重开时保留任务句柄）
  useEffect(() => {
    const justOpened = props.open && !prevOpenRef.current;
    prevOpenRef.current = props.open;
    if (!justOpened) return;
    setTask((prev) => (prev && prev.state === 'running' ? prev : null));
    setFailed(false);
    setModelId((prev) => (prev && modelOptions.some((o) => o.value === prev) ? prev : (modelOptions[0]?.value ?? '')));
  }, [modelOptions, props.open]);

  // 任务运行中轮询状态
  useEffect(() => {
    if (!props.open || !task || task.state !== 'running') {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getQuantizeStatus(task.taskId)
        .then(setTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [props.open, task]);

  // 启动量化任务
  const handleStart = useCallback(async () => {
    if (!selectedModelId || loading || running) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      setTask(
        await localLlmApi.quantizeModel({
          modelId: selectedModelId,
          type,
          allowRequantize,
          ...(imatrixPath.trim() ? { imatrixPath: imatrixPath.trim() } : {}),
          ...(threads !== null ? { threads } : {}),
        }),
      );
    } catch {
      setFailed(true);
      setTask(null);
    } finally {
      setLoading(false);
    }
  }, [allowRequantize, imatrixPath, loading, running, selectedModelId, threads, type]);

  // 取消当前量化任务
  const handleCancel = useCallback(async () => {
    if (!task || task.state !== 'running' || cancelLoading) {
      return;
    }
    setCancelLoading(true);
    try {
      setTask(await localLlmApi.cancelQuantize(task.taskId));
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
      title={t('llm.量化 GGUF 模型')}
      footer={null}
      width={640}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {modelOptions.length === 0 ? (
        <Notice>{t('llm.当前没有可量化的模型。')}</Notice>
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
            <span>{t('llm.目标量化类型')}</span>
            <Select
              value={type}
              options={LOCAL_LLM_QUANTIZATION_TYPES.map((value) => ({ value, label: value }))}
              onChange={(value: LocalLlmQuantizationType) => setType(value)}
              disabled={loading || running}
            />
          </FieldRow>
          <FieldRow>
            <Checkbox
              checked={allowRequantize}
              disabled={loading || running}
              onChange={(event) => setAllowRequantize(event.target.checked)}
            >
              {t('llm.允许重新量化已量化模型（--allow-requantize）')}
            </Checkbox>
          </FieldRow>
          <FieldRow>
            <span>{t('llm.imatrix 文件路径（可选）')}</span>
            <Input
              value={imatrixPath}
              placeholder={t('llm.例如 C:\\\\path\\\\imatrix.gguf；留空不使用')}
              disabled={loading || running}
              onChange={(event) => setImatrixPath(event.target.value)}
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
          <ActionRow>
            <Button
              type="primary"
              loading={loading}
              disabled={loading || running || !selectedModelId}
              onClick={() => {
                void handleStart();
              }}
            >
              {t('llm.开始量化')}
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
                {t('llm.取消量化')}
              </Button>
            ) : null}
          </ActionRow>
          {failed ? <StatusText>{t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE)}</StatusText> : null}
          {task ? (
            <StatusText>
              {task.state === 'running'
                ? t('llm.正在量化：{{p0}}…', { p0: task.type })
                : task.state === 'done'
                  ? t('llm.量化完成：{{p0}}，模型目录会自动重扫。', {
                      p0: task.outputFileName ?? t('llm.输出文件'),
                    })
                  : task.state === 'cancelled'
                    ? t('llm.量化已取消。')
                    : t('llm.量化失败：{{p0}}', { p0: task.error ?? t('llm.未知错误') })}
            </StatusText>
          ) : null}
        </>
      )}
    </Modal>
  );
}
