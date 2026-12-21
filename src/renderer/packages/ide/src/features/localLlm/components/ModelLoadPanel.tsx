/**
 * 模型加载面板：组合显存估算、加载预设、实例状态与加载/卸载操作。
 */
import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from 'antd';
import {
  DownOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  UpOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type {
  LocalLlmActivity,
  LocalLlmCapabilitiesResponse,
  LocalLlmEstimateResponse,
  LocalLlmInstanceSnapshot,
  LocalLlmLoadPreset,
  LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';
import { localLlmApi } from '../apis/localLlmApi';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  buildLoadPreset,
  createLoadPresetForm,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import {
  applyVramCalibration,
  buildVramCalibrationKey,
  readVramCalibration,
} from '../utils/localLlmCalibration';
import { readSavedLoadForm, writeSavedLoadForm } from '../utils/localLlmPreferences';
import { InstanceStatusList } from './InstanceStatusList';
import { LoadPresetFields } from './LoadPresetFields';
import { MemoryEstimate } from './MemoryEstimate';
import { SectionBlock, SectionTitle } from './localLlmDetail.styles';

// 加载面板根容器
const PanelWrap = styled.section`
  display: flex;
  flex-direction: column;
  gap: 14px;
`;

// 参数折叠行
const ToggleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`;

// 底部操作区
const Footer = styled.div`
  position: sticky;
  bottom: -20px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin: 4px -20px -20px;
  padding: 12px 20px;
  border-top: 1px solid ${theme.border};
  background: ${theme.panel};
`;

// 操作提示
const ActionHint = styled.span`
  flex: 1;
  min-width: 0;
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textMuted};
`;

// 模型加载面板属性
interface ModelLoadPanelProps {
  // 当前模型
  model: LocalLlmModelSummary;
  // 该模型的实例列表
  instances: LocalLlmInstanceSnapshot[];
  // 全局派生操作
  activities: LocalLlmActivity[];
  // 模块能力信息
  capabilities: LocalLlmCapabilitiesResponse | null;
  // 进行中的动作
  pending: ReadonlySet<LocalLlmAction>;
  // 请求加载
  onLoad: (modelId: string, preset: LocalLlmLoadPreset) => void | Promise<void>;
  // 请求卸载
  onUnload: (instanceId: string) => void | Promise<void>;
}

// 当前已有实例时阻止再次加载的状态
const BUSY_STATES: LocalLlmInstanceSnapshot['state'][] = [
  'queued',
  'loading',
  'unloading',
  'ready',
  'busy',
  'idle',
];

// 模型加载面板
export function ModelLoadPanel(props: ModelLoadPanelProps): ReactElement {
  // 解构模型、实例、能力与回调
  const { model, instances, activities, capabilities, pending, onLoad, onUnload } = props;
  // 加载预设表单状态；若该模型有保存过的表单则合并覆盖默认值
  const [form, setForm] = useState<LoadPresetFormState>(() => ({
    ...createLoadPresetForm(model),
    ...(readSavedLoadForm(model.id) ?? {}),
  }));
  // 是否展开高级参数
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // 当前表单对应的动态显存/内存估算
  const [estimate, setEstimate] = useState<LocalLlmEstimateResponse | null>(null);
  // 自动查找 GPU 层数中
  const [autoGpuLayersLoading, setAutoGpuLayersLoading] = useState(false);
  // 自动查找结果提示
  const [autoGpuLayersMessage, setAutoGpuLayersMessage] = useState<string | null>(null);
  // 当前加载表单维度对应的已测显存校准值
  const measuredVramBytes = useMemo(
    () =>
      readVramCalibration(
        buildVramCalibrationKey(model.id, {
          gpuLayers: form.gpuLayers,
          kvCacheType: form.kvCacheType,
          batchSize: form.batchSize,
          cpuMoeMode: form.cpuMoeMode,
        }),
      ),
    [form.batchSize, form.cpuMoeMode, form.gpuLayers, form.kvCacheType, model.id],
  );
  // 校准后的估算：有实测显存时替换显存部分并重新判断是否放得下
  const calibratedEstimate = useMemo(
    () => (estimate ? applyVramCalibration(estimate, measuredVramBytes) : null),
    [estimate, measuredVramBytes],
  );

  // 表单变化后防抖请求动态估算；组件卸载或表单再次变化时丢弃旧结果
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      const preset = buildLoadPreset(form, capabilities);
      localLlmApi
        .estimateMemory({ modelId: model.id, preset })
        .then((next) => {
          if (active) {
            setEstimate(next);
          }
        })
        .catch(() => {
          if (active) {
            setEstimate(null);
          }
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [capabilities, form, model.id]);

  // 合并表单片段
  const patchForm = useCallback((patch: Partial<LoadPresetFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }));
  }, []);

  // 按当前显存预算自动查找可放下的最大 GPU 层数
  const handleAutoGpuLayers = useCallback(async () => {
    if (autoGpuLayersLoading) {
      return;
    }
    setAutoGpuLayersLoading(true);
    setAutoGpuLayersMessage(null);
    try {
      const preset = buildLoadPreset(form, capabilities);
      const result = await localLlmApi.autoGpuLayers({ modelId: model.id, preset });
      if (result.gpuLayers === null) {
        setAutoGpuLayersMessage('当前显存与内存预算下连 0 层都放不下');
      } else {
        patchForm({ gpuLayers: result.gpuLayers });
        setAutoGpuLayersMessage(`已自动选择 ${result.gpuLayers} 层（探测 ${result.probes} 次）`);
      }
    } catch {
      setAutoGpuLayersMessage('自动查找失败，请稍后重试');
    } finally {
      setAutoGpuLayersLoading(false);
    }
  }, [autoGpuLayersLoading, capabilities, form, model.id, patchForm]);

  // 当前主要实例（优先展示非未加载实例）
  const primary = useMemo(
    () => instances.find((instance) => instance.state !== 'unloaded') ?? instances[0] ?? null,
    [instances],
  );
  // 加载请求是否进行中
  const loadLoading =
    pending.has('loadInstance') ||
    primary?.state === 'queued' ||
    primary?.state === 'loading';
  // 卸载请求是否进行中
  const unloadLoading = pending.has('unloadInstance') || primary?.state === 'unloading';
  // 当前是否已有阻碍再次加载的实例状态
  const hasBusyInstance = primary ? BUSY_STATES.includes(primary.state) : false;
  // 加载按钮禁用条件
  const loadDisabled =
    !capabilities ||
    !model.loadable ||
    hasBusyInstance ||
    pending.has('loadInstance') ||
    pending.has('unloadInstance');
  // 卸载按钮禁用条件
  const unloadDisabled =
    !primary ||
    primary.state === 'unloaded' ||
    !primary.canUnload ||
    pending.has('unloadInstance') ||
    pending.has('loadInstance');

  // 加载按钮提示
  let loadTitle = '加载模型';
  if (!model.loadable) {
    loadTitle = '当前模型不可加载';
  } else if (!capabilities) {
    loadTitle = '模块能力信息尚不可用';
  } else if (hasBusyInstance) {
    loadTitle = '模型已加载或正在加载';
  }
  // 卸载按钮提示
  let unloadTitle = '卸载模型实例';
  if (!primary || primary.state === 'unloaded') {
    unloadTitle = '当前没有可卸载的实例';
  } else if (!primary.canUnload) {
    unloadTitle = '实例存在活跃请求，暂不可卸载';
  }

  // 使用当前表单与能力生成预设并请求加载
  const handleLoad = useCallback(() => {
    const preset = buildLoadPreset(form, capabilities);
    writeSavedLoadForm(model.id, form);
    void onLoad(model.id, preset);
  }, [capabilities, form, model.id, onLoad]);
  // 请求卸载主实例
  const handleUnload = useCallback(() => {
    if (primary) {
      void onUnload(primary.id);
    }
  }, [primary, onUnload]);

  return (
    <PanelWrap>
      <MemoryEstimate
        model={model}
        capabilities={capabilities}
        backend={form.backend}
        estimate={calibratedEstimate}
        measuredVramBytes={measuredVramBytes}
      />
      <SectionBlock>
        <ToggleRow>
          <SectionTitle>加载参数</SectionTitle>
          <Button
            type="text"
            size="small"
            icon={advancedOpen ? <UpOutlined /> : <DownOutlined />}
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((open) => !open)}
          >
            {advancedOpen ? '收起高级参数' : '高级参数'}
          </Button>
        </ToggleRow>
        <LoadPresetFields
          form={form}
          capabilities={capabilities}
          loraFiles={model.resources.loraFiles ?? []}
          hasMmproj={model.resources.hasMmproj}
          hasDraft={model.resources.hasDraft}
          advancedOpen={advancedOpen}
          onChange={patchForm}
          onAutoGpuLayers={handleAutoGpuLayers}
          autoGpuLayersLoading={autoGpuLayersLoading}
          autoGpuLayersMessage={autoGpuLayersMessage}
        />
      </SectionBlock>
      <InstanceStatusList model={model} instances={instances} activities={activities} />
      <Footer>
        <ActionHint>{primary && !primary.canUnload ? '存在活跃请求，暂不可卸载' : ''}</ActionHint>
        <Button
          icon={<PoweroffOutlined />}
          danger
          loading={unloadLoading}
          disabled={unloadDisabled}
          title={unloadTitle}
          aria-label={unloadTitle}
          onClick={handleUnload}
        >
          卸载实例
        </Button>
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          loading={loadLoading}
          disabled={loadDisabled}
          title={loadTitle}
          aria-label={loadTitle}
          onClick={handleLoad}
        >
          加载模型
        </Button>
      </Footer>
    </PanelWrap>
  );
}
