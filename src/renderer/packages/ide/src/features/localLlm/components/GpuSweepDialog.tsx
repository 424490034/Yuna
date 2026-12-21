/**
 * GPU 层数加载参数扫描窗口：对模型按候选 gpuLayers 依次加载、测速并展示结果。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Modal, Select } from 'antd';
import styled from 'styled-components';
import {
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_CPU_MOE_MODES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmGpuSweepStatus,
  type LocalLlmKvCacheType,
  type LocalLlmCpuMoeMode,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { getYunaRootPopupContainer } from '../../yuna/utils/yunaPopupContainer';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  buildLoadPreset,
  createLoadPresetForm,
} from '../utils/loadPreset';
import { readSavedLoadForm, writeSavedLoadForm } from '../utils/localLlmPreferences';
import { formatBytes } from '../utils/modelFormat';
import {
  buildVramCalibrationKey,
  writeVramCalibration,
} from '../utils/localLlmCalibration';

// 表单行
const FieldRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 结果表
const ResultTable = styled.div`
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-sm);
`;

// 单行结果
const ResultRow = styled.div`
  display: grid;
  grid-template-columns: 48px 66px 52px 52px 58px 66px 78px 84px 1fr 72px;
  gap: 6px;
  padding: 6px 8px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
`;

// 结果标题
const ResultHead = styled(ResultRow)`
  color: ${theme.textMuted};
  border: none;
  padding-top: 0;
  padding-bottom: 0;
`;

// 提示文字
const Notice = styled.div`
  margin-top: 12px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 扫描窗口属性
interface GpuSweepDialogProps {
  // 是否打开
  open: boolean;
  // 关闭
  onClose: () => void;
  // 当前快照
  snapshot: LocalLlmSnapshot;
}

// 解析候选层数：逗号/空白分隔，去重后 1–8 个、0–200
function parseCandidates(input: string): number[] | null {
  const values = input
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => Number(part));
  if (
    values.length === 0 ||
    values.length > 8 ||
    values.some((value) => !Number.isInteger(value) || value < 0 || value > 200)
  ) {
    return null;
  }
  return [...new Set(values)];
}

// 解析 KV 缓存类型候选；空文本表示不增加这一维
function parseKvCacheTypes(input: string): LocalLlmKvCacheType[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = input
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (
    values.some(
      (value) => !LOCAL_LLM_KV_CACHE_TYPES.includes(value as LocalLlmKvCacheType),
    )
  ) {
    return null;
  }
  return [...new Set(values)] as LocalLlmKvCacheType[];
}

// 解析批次大小候选；空文本表示不增加这一维
function parseBatchSizes(input: string): number[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = input
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => Number(part));
  if (
    values.length === 0 ||
    values.some((value) => !Number.isInteger(value) || value < 1 || value > 65536)
  ) {
    return null;
  }
  return [...new Set(values)];
}

// 解析 CPU MoE 模式候选；空文本表示不增加这一维
function parseCpuMoeModes(input: string): LocalLlmCpuMoeMode[] | null {
  if (!input.trim()) {
    return [];
  }
  const values = input
    .split(/[\s,，]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (
    values.some(
      (value) => !LOCAL_LLM_CPU_MOE_MODES.includes(value as LocalLlmCpuMoeMode),
    )
  ) {
    return null;
  }
  return [...new Set(values)] as LocalLlmCpuMoeMode[];
}

// GPU 层数扫描窗口
export function GpuSweepDialog(props: GpuSweepDialogProps): ReactElement {
  // 可选模型
  const modelOptions = useMemo(
    () => props.snapshot.models.map((model) => ({ value: model.id, label: model.displayName })),
    [props.snapshot.models],
  );
  // 选中的模型
  const [modelId, setModelId] = useState('');
  // 候选层数文本
  const [candidatesText, setCandidatesText] = useState('0,8,16,24,32');
  // 可选 KV 缓存类型候选文本
  const [kvTypesText, setKvTypesText] = useState('');
  // 可选批次大小候选文本
  const [batchSizesText, setBatchSizesText] = useState('');
  // 可选 CPU MoE 模式候选文本
  const [moeModesText, setMoeModesText] = useState('');
  // 可选提示词
  const [prompt, setPrompt] = useState('');
  // 最多生成 token
  const [maxTokens, setMaxTokens] = useState<number | null>(64);
  // 当前任务
  const [task, setTask] = useState<LocalLlmGpuSweepStatus | null>(null);
  // 启动中
  const [loading, setLoading] = useState(false);
  // 启动失败或参数错误提示
  const [message, setMessage] = useState<string | null>(null);

  // 当前模型 ID
  const selectedModelId = modelId || modelOptions[0]?.value || '';
  // 是否运行中
  const running = task?.state === 'running';

  // 打开时重置并选择第一个模型
  useEffect(() => {
    if (!props.open) {
      return;
    }
    setTask(null);
    setMessage(null);
    if (!modelOptions.some((option) => option.value === modelId)) {
      setModelId(modelOptions[0]?.value ?? '');
    }
  }, [modelId, modelOptions, props.open]);

  // 运行中轮询任务状态
  useEffect(() => {
    if (!task || task.state !== 'running') {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getGpuSweepStatus(task.taskId)
        .then(setTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [task]);

  // 完成的候选结果写入本地显存校准缓存
  useEffect(() => {
    if (!task) {
      return;
    }
    for (const row of task.rows) {
      if (row.state === 'done' && row.measuredVramBytes !== null) {
        writeVramCalibration(
          buildVramCalibrationKey(task.modelId, {
            gpuLayers: row.gpuLayers,
            kvCacheType: row.kvCacheType,
            batchSize: row.batchSize,
            cpuMoeMode: row.cpuMoeMode,
          }),
          row.measuredVramBytes,
        );
      }
    }
  }, [task]);

  // 启动扫描
  const handleStart = useCallback(async () => {
    if (!selectedModelId || loading || running) {
      return;
    }
    const candidates = parseCandidates(candidatesText);
    if (!candidates) {
      setMessage('请输入 1–8 个 0–200 的整数层数，用逗号或空格分隔');
      return;
    }
    const kvCacheTypes = parseKvCacheTypes(kvTypesText);
    if (!kvCacheTypes) {
      setMessage(`KV 缓存类型只能使用：${LOCAL_LLM_KV_CACHE_TYPES.join(', ')}`);
      return;
    }
    const batchSizes = parseBatchSizes(batchSizesText);
    if (!batchSizes) {
      setMessage('批次大小必须是 1–65536 的整数，用逗号或空格分隔');
      return;
    }
    const cpuMoeModes = parseCpuMoeModes(moeModesText);
    if (!cpuMoeModes) {
      setMessage(`CPU MoE 模式只能使用：${LOCAL_LLM_CPU_MOE_MODES.join(', ')}`);
      return;
    }
    if (
      candidates.length *
        Math.max(1, kvCacheTypes.length) *
        Math.max(1, batchSizes.length) *
        Math.max(1, cpuMoeModes.length) >
      8
    ) {
      setMessage('GPU 层数、KV 缓存类型、批次大小与 MoE 模式组合总数不能超过 8 个');
      return;
    }
    const model = props.snapshot.models.find((item) => item.id === selectedModelId);
    if (!model || !props.snapshot.capabilities) {
      setMessage('当前模型能力信息不可用');
      return;
    }
    const form = {
      ...createLoadPresetForm(model),
      ...(readSavedLoadForm(model.id) ?? {}),
    };
    setLoading(true);
    setMessage(null);
    try {
      setTask(
        await localLlmApi.startGpuSweep({
          modelId: selectedModelId,
          preset: buildLoadPreset(form, props.snapshot.capabilities),
          candidates,
          ...(kvCacheTypes.length > 0 ? { kvCacheTypes } : {}),
          ...(batchSizes.length > 0 ? { batchSizes } : {}),
          ...(cpuMoeModes.length > 0 ? { cpuMoeModes } : {}),
          ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
          ...(maxTokens !== null ? { maxTokens } : {}),
        }),
      );
    } catch {
      setMessage(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    } finally {
      setLoading(false);
    }
  }, [
    candidatesText,
    batchSizesText,
    moeModesText,
    kvTypesText,
    loading,
    maxTokens,
    prompt,
    props.snapshot.capabilities,
    props.snapshot.models,
    running,
    selectedModelId,
  ]);

  // 把某档 GPU 层数写入该模型的已保存默认加载表单
  const handleUseRow = useCallback(
    (row: LocalLlmGpuSweepStatus['rows'][number]) => {
      const model = props.snapshot.models.find((item) => item.id === selectedModelId);
      if (!model) {
        return;
      }
      const form = {
        ...createLoadPresetForm(model),
        ...(readSavedLoadForm(model.id) ?? {}),
        gpuLayers: row.gpuLayers,
        ...(row.kvCacheType ? { kvCacheType: row.kvCacheType } : {}),
        ...(row.batchSize !== null ? { batchSize: row.batchSize } : {}),
        ...(row.cpuMoeMode ? { cpuMoeMode: row.cpuMoeMode } : {}),
      };
      writeSavedLoadForm(model.id, form);
      setMessage(
        `已把 GPU 层数 ${row.gpuLayers}${row.kvCacheType ? ` / KV ${row.kvCacheType}` : ''}${row.batchSize !== null ? ` / batch ${row.batchSize}` : ''}${row.cpuMoeMode ? ` / MoE ${row.cpuMoeMode}` : ''} 保存为 ${model.displayName} 的默认加载设置`,
      );
    },
    [props.snapshot.models, selectedModelId],
  );

  return (
    <Modal
      open={props.open}
      title="GPU 层数扫描"
      footer={null}
      width={980}
      destroyOnHidden
      onCancel={props.onClose}
      getContainer={getYunaRootPopupContainer}
    >
      {modelOptions.length === 0 ? (
        <Notice>当前没有可扫描的模型。</Notice>
      ) : (
        <>
          <FieldRow>
            <span>模型</span>
            <Select
              value={selectedModelId}
              options={modelOptions}
              disabled={loading || running}
              onChange={setModelId}
            />
          </FieldRow>
          <FieldRow>
            <span>GPU 层数候选（逗号或空格分隔，最多 8 个）</span>
            <Input
              value={candidatesText}
              disabled={loading || running}
              onChange={(event) => setCandidatesText(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>KV 缓存类型候选（可选，逗号分隔；留空使用基础预设）</span>
            <Input
              value={kvTypesText}
              placeholder={LOCAL_LLM_KV_CACHE_TYPES.join(', ')}
              disabled={loading || running}
              onChange={(event) => setKvTypesText(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>批次大小候选（可选，逗号分隔；留空使用基础预设）</span>
            <Input
              value={batchSizesText}
              placeholder="例如 512, 1024"
              disabled={loading || running}
              onChange={(event) => setBatchSizesText(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>CPU MoE 模式候选（可选，逗号分隔；留空使用基础预设）</span>
            <Input
              value={moeModesText}
              placeholder={LOCAL_LLM_CPU_MOE_MODES.join(', ')}
              disabled={loading || running}
              onChange={(event) => setMoeModesText(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>提示词（留空使用默认）</span>
            <Input
              value={prompt}
              disabled={loading || running}
              onChange={(event) => setPrompt(event.target.value)}
            />
          </FieldRow>
          <FieldRow>
            <span>最多生成 token</span>
            <InputNumber
              min={1}
              max={512}
              value={maxTokens}
              disabled={loading || running}
              onChange={setMaxTokens}
            />
          </FieldRow>
          <Notice>
            扫描会卸载该模型的已有实例，每档加载后测一次并卸载；请确认没有正在进行的请求。
          </Notice>
          <Button
            type="primary"
            loading={loading}
            disabled={loading || running || !selectedModelId}
            onClick={() => {
              void handleStart();
            }}
          >
            开始扫描
          </Button>
          {message ? <Notice>{message}</Notice> : null}
          {task ? (
            <ResultTable aria-label="GPU 层数扫描结果">
              <ResultHead>
                <span>GPU 层</span>
                <span>KV 缓存</span>
                <span>批次</span>
                <span>MoE</span>
                <span>状态</span>
                <span>耗时(ms)</span>
                <span>token/s</span>
                <span>显存</span>
                <span>错误</span>
                <span>操作</span>
              </ResultHead>
              {task.rows.map((row) => (
                <ResultRow
                  key={`${row.gpuLayers}-${row.kvCacheType ?? 'base'}-${row.batchSize ?? 'base'}-${row.cpuMoeMode ?? 'base'}`}
                >
                  <span>{row.gpuLayers}</span>
                  <span>{row.kvCacheType ?? '-'}</span>
                  <span>{row.batchSize ?? '-'}</span>
                  <span>{row.cpuMoeMode ?? '-'}</span>
                  <span>{row.state}</span>
                  <span>{row.elapsedMs ?? '-'}</span>
                  <span>{row.tokensPerSecond ?? '-'}</span>
                  <span>
                    {row.measuredVramBytes === null
                      ? '-'
                      : formatBytes(row.measuredVramBytes)}
                  </span>
                  <span>{row.error ?? ''}</span>
                  <span>
                    {row.state === 'done' ? (
                      <Button
                        type="text"
                        size="small"
                        title="设为默认 GPU 层数"
                        aria-label={`把 GPU 层数 ${row.gpuLayers}${row.kvCacheType ? ` 和 KV ${row.kvCacheType}` : ''} 设为默认`}
                        onClick={() => handleUseRow(row)}
                      >
                        设为默认
                      </Button>
                    ) : null}
                  </span>
                </ResultRow>
              ))}
            </ResultTable>
          ) : null}
        </>
      )}
    </Modal>
  );
}
