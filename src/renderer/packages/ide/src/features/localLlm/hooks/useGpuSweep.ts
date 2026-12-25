/**
 * GPU 层数扫描的调度 hook：候选解析、启动、轮询与校准回写。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LOCAL_LLM_CPU_MOE_MODES,
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmGpuSweepStatus,
  type LocalLlmSnapshot,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { buildLoadPreset, createLoadPresetForm } from '../utils/loadPreset';
import { readSavedLoadForm, writeSavedLoadForm } from '../utils/localLlmPreferences';
import { buildVramCalibrationKey, writeVramCalibration } from '../utils/localLlmCalibration';
import {
  parseBatchSizes,
  parseCandidates,
  parseCpuMoeModes,
  parseKvCacheTypes,
} from '../utils/gpuSweepParse';
import type { GpuSweepDraft } from '../components/GpuSweepForm';

// hook 依赖
interface GpuSweepDeps {
  open: boolean;
  snapshot: LocalLlmSnapshot;
}

// 扫描调度状态
export function useGpuSweep(deps: GpuSweepDeps) {
  const { open, snapshot } = deps;
  const t = useLocalLlmT();
  // 可选模型
  const modelOptions = useMemo(
    () => snapshot.models.map((model) => ({ value: model.id, label: model.displayName })),
    [snapshot.models],
  );
  // 表单草稿
  const [draft, setDraft] = useState<GpuSweepDraft>({
    modelId: '',
    candidatesText: '0,8,16,24,32',
    kvTypesText: '',
    batchSizesText: '',
    moeModesText: '',
    prompt: '',
    maxTokens: 64,
  });
  // 当前任务
  const [task, setTask] = useState<LocalLlmGpuSweepStatus | null>(null);
  // 启动中
  const [loading, setLoading] = useState(false);
  // 启动失败或参数错误提示
  const [message, setMessage] = useState<string | null>(null);

  // 当前模型 ID
  const selectedModelId = draft.modelId || modelOptions[0]?.value || '';
  // 是否运行中
  const running = task?.state === 'running';

  // 合并草稿片段
  const patchDraft = useCallback((patch: Partial<GpuSweepDraft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
  }, []);

  // 打开瞬间重置一次；快照推送导致引用变化时不得再清任务
  const prevOpen = useRef(false);
  useEffect(() => {
    if (open && !prevOpen.current) {
      setTask(null);
      setMessage(null);
      setDraft((previous) =>
        modelOptions.some((option) => option.value === previous.modelId)
          ? previous
          : { ...previous, modelId: modelOptions[0]?.value ?? '' },
      );
    }
    prevOpen.current = open;
  }, [modelOptions, open]);

  const sweepTaskId = task?.taskId ?? null;
  const sweepRunning = task?.state === 'running';
  // 弹窗打开且任务运行中轮询状态
  useEffect(() => {
    if (!open || !sweepTaskId || !sweepRunning) {
      return;
    }
    const timer = setInterval(() => {
      void localLlmApi
        .getGpuSweepStatus(sweepTaskId)
        .then(setTask)
        .catch(() => undefined);
    }, 800);
    return () => clearInterval(timer);
  }, [open, sweepRunning, sweepTaskId]);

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
  const start = useCallback(async () => {
    if (!selectedModelId || loading || running) {
      return;
    }
    const candidates = parseCandidates(draft.candidatesText);
    if (!candidates) {
      setMessage(t('llm.请输入 1–8 个 0–200 的整数层数，用逗号或空格分隔'));
      return;
    }
    const kvCacheTypes = parseKvCacheTypes(draft.kvTypesText);
    if (!kvCacheTypes) {
      setMessage(
        t('llm.KV 缓存类型只能使用：{{p0}}', {
          p0: LOCAL_LLM_KV_CACHE_TYPES.join(', '),
        }),
      );
      return;
    }
    const batchSizes = parseBatchSizes(draft.batchSizesText);
    if (!batchSizes) {
      setMessage(t('llm.批次大小必须是 1–65536 的整数，用逗号或空格分隔'));
      return;
    }
    const cpuMoeModes = parseCpuMoeModes(draft.moeModesText);
    if (!cpuMoeModes) {
      setMessage(
        t('llm.CPU MoE 模式只能使用：{{p0}}', {
          p0: LOCAL_LLM_CPU_MOE_MODES.join(', '),
        }),
      );
      return;
    }
    if (
      candidates.length *
        Math.max(1, kvCacheTypes.length) *
        Math.max(1, batchSizes.length) *
        Math.max(1, cpuMoeModes.length) >
      8
    ) {
      setMessage(t('llm.GPU 层数、KV 缓存类型、批次大小与 MoE 模式组合总数不能超过 8 个'));
      return;
    }
    const model = snapshot.models.find((item) => item.id === selectedModelId);
    if (!model || !snapshot.capabilities) {
      setMessage(t('llm.当前模型能力信息不可用'));
      return;
    }
    const form = {
      ...createLoadPresetForm(model),
      ...(readSavedLoadForm(model.id) ?? {}),
    };
    setLoading(true);
    setMessage(null);
    try {
      const resp = await localLlmApi.startGpuSweep({
        modelId: selectedModelId,
        preset: buildLoadPreset(form, snapshot.capabilities),
        candidates,
        ...(kvCacheTypes.length > 0 ? { kvCacheTypes } : {}),
        ...(batchSizes.length > 0 ? { batchSizes } : {}),
        ...(cpuMoeModes.length > 0 ? { cpuMoeModes } : {}),
        ...(draft.prompt.trim() ? { prompt: draft.prompt.trim() } : {}),
        ...(draft.maxTokens !== null ? { maxTokens: draft.maxTokens } : {}),
      });
      setTask(resp);
    } catch {
      setMessage(t(`llm.${LOCAL_LLM_UNAVAILABLE_MESSAGE}`));
    } finally {
      setLoading(false);
    }
  }, [draft, loading, running, selectedModelId, snapshot, t]);

  // 把某行结果设为该模型的默认加载设置
  const useRow = useCallback(
    (row: LocalLlmGpuSweepStatus['rows'][number]) => {
      const model = snapshot.models.find((item) => item.id === selectedModelId);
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
        t('llm.已把 GPU 层数 {{p0}}{{p1}}{{p2}}{{p3}} 保存为 {{p4}} 的默认加载设置', {
          p0: row.gpuLayers,
          p1: row.kvCacheType
            ? t('llm. / KV {{p0}}', { p0: row.kvCacheType })
            : '',
          p2: row.batchSize !== null
            ? t('llm. / batch {{p0}}', { p0: row.batchSize })
            : '',
          p3: row.cpuMoeMode ? t('llm. / MoE {{p0}}', { p0: row.cpuMoeMode }) : '',
          p4: model.displayName,
        }),
      );
    },
    [selectedModelId, snapshot.models, t],
  );

  return { draft, patchDraft, modelOptions, selectedModelId, running, loading, message, task, start, useRow };
}
