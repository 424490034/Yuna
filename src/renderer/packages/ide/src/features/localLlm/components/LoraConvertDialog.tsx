/**
 * PEFT LoRA 目录转 GGUF 窗口：填写 PEFT 目录、基础模型目录与可选脚本并轮询任务状态。
 */
import { useCallback, useEffect, useState, useRef } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, Modal, Select } from 'antd';
import { StopOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import {
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmLoraConvertStatus,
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

// 状态文字
const StatusText = styled.div`
  margin-top: 12px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
  overflow-wrap: anywhere;
`;

// 操作按钮行
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// LoRA 转换窗口属性
interface LoraConvertDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
}

// PEFT LoRA 转 GGUF 窗口
export function LoraConvertDialog(props: LoraConvertDialogProps): ReactElement {
  // 界面翻译
  const t = useLocalLlmT();
  // PEFT 目录
  const [peftDir, setPeftDir] = useState('');
  // 基础模型目录
  const [baseDir, setBaseDir] = useState('');
  // 可选转换脚本
  const [scriptPath, setScriptPath] = useState('');
  // 输出类型
  const [outType, setOutType] = useState<'f16' | 'bf16' | 'f32' | 'q8_0'>('f16');
  // 当前任务
  const [task, setTask] = useState<LocalLlmLoraConvertStatus | null>(null);
  // 启动中
  const [loading, setLoading] = useState(false);
  // 启动失败
  const [failed, setFailed] = useState(false);
  // 取消请求中
  const [cancelLoading, setCancelLoading] = useState(false);

  // 是否运行中
  const running = task?.state === 'running';

  // 弹窗上一次打开状态
  const prevOpenRef = useRef(false);
  // 打开时重置（运行中任务重开时保留任务句柄）
  useEffect(() => {
    const justOpened = props.open && !prevOpenRef.current;
    prevOpenRef.current = props.open;
    if (!justOpened) return;
    setTask((prev) => (prev && prev.state === 'running' ? prev : null));
    setFailed(false);
  }, [props.open]);

  // 轮询任务状态
  useEffect(() => {
    if (!props.open || !task || task.state !== 'running') {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getLoraConvertStatus(task.taskId)
        .then(setTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [props.open, task]);

  // 启动转换
  const handleStart = useCallback(async () => {
    if (!peftDir.trim() || !baseDir.trim() || loading || running) {
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      setTask(
        await localLlmApi.convertLoraToGguf({
          peftDir: peftDir.trim(),
          baseDir: baseDir.trim(),
          ...(scriptPath.trim() ? { scriptPath: scriptPath.trim() } : {}),
          outType,
        }),
      );
    } catch {
      setFailed(true);
      setTask(null);
    } finally {
      setLoading(false);
    }
  }, [baseDir, loading, outType, peftDir, running, scriptPath]);

  // 取消任务
  const handleCancel = useCallback(async () => {
    if (!task || task.state !== 'running' || cancelLoading) {
      return;
    }
    setCancelLoading(true);
    try {
      setTask(await localLlmApi.cancelLoraConvert(task.taskId));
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
      title={t('llm.PEFT LoRA 转为 GGUF')}
      footer={null}
      width={680}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      <FieldRow>
        <span>{t('llm.PEFT 目录（含 adapter_config.json 与 adapter_model.safetensors）')}</span>
        <Input
          value={peftDir}
          placeholder={t('llm.例如 D:\\\\lora\\\\my-peft-adapter')}
          disabled={loading || running}
          onChange={(event) => setPeftDir(event.target.value)}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.基础模型目录（含 config.json）')}</span>
        <Input
          value={baseDir}
          placeholder={t('llm.例如 D:\\\\models\\\\base-model-hf')}
          disabled={loading || running}
          onChange={(event) => setBaseDir(event.target.value)}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.convert_lora_to_gguf.py 脚本路径（可选，默认在运行时查找）')}</span>
        <Input
          value={scriptPath}
          placeholder={t('llm.例如 C:\\\\llama.cpp\\\\convert_lora_to_gguf.py')}
          disabled={loading || running}
          onChange={(event) => setScriptPath(event.target.value)}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.输出类型')}</span>
        <Select
          value={outType}
          options={[
            { value: 'f16', label: 'f16' },
            { value: 'bf16', label: 'bf16' },
            { value: 'f32', label: 'f32' },
            { value: 'q8_0', label: 'q8_0' },
          ]}
          disabled={loading || running}
          onChange={(value: 'f16' | 'bf16' | 'f32' | 'q8_0') => setOutType(value)}
        />
      </FieldRow>
      <ActionRow>
        <Button
          type="primary"
          loading={loading}
          disabled={loading || running || !peftDir.trim() || !baseDir.trim()}
          onClick={() => {
            void handleStart();
          }}
        >
          {t('llm.开始转换')}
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
            {t('llm.取消转换')}
          </Button>
        ) : null}
      </ActionRow>
      {failed ? <StatusText>{t('llm.' + LOCAL_LLM_UNAVAILABLE_MESSAGE)}</StatusText> : null}
      {task ? (
        <StatusText>
          {task.state === 'running'
            ? t('llm.正在转换：{{p0}} → {{p1}}…', { p0: task.adapterName, p1: task.outType })
            : task.state === 'done'
              ? t('llm.转换完成：{{p0}}，模型目录会自动重扫。', {
                  p0: task.outputFileName ?? t('llm.输出文件'),
                })
              : task.state === 'cancelled'
                ? t('llm.转换已取消。')
                : t('llm.转换失败：{{p0}}', { p0: task.error ?? t('llm.未知错误') })}
        </StatusText>
      ) : null}
    </Modal>
  );
}
