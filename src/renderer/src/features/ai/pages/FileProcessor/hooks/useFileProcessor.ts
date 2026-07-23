import { useState, useCallback, useEffect } from 'react';
import { message } from 'antd';
import { PRESETS_FILE_PROCESSORS } from '../../../../../../../shared/fileProcessingPresets';
import { useFileProcessorSetDefault } from '../../../../../apis/aiRuntime/fileProcessor';
import { useFileProcessingPreferences } from './useFileProcessingPreferences';
import { useAvailableFileProcessors } from './useAvailableFileProcessors';
import { FileProcessorFeature } from '../types';

/** 文件处理器页面状态管理 hook */
export function useFileProcessor() {
  const [defaultProcessor, setDefaultProcessor] = useState<string>('system');
  const [activeFeature, setActiveFeature] = useState<FileProcessorFeature | 'all'>('all');
  const [selectedProcessorId, setSelectedProcessorId] = useState<string | null>(null);
  const [availabilities, setAvailabilities] = useState<Record<string, boolean>>({});

  const [{ loading: settingDefault }, runSetDefault] = useFileProcessorSetDefault();
  const {
    overrides,
    loadAllOverrides,
    saveApiKeys,
    saveCapabilityOverride,
    saveOptions,
    getMergedConfig,
  } = useFileProcessingPreferences();

  const { processors: availableProcessors, loading: loadingAvailability } = useAvailableFileProcessors();

  // 初始化：加载覆盖配置
  useEffect(() => {
    loadAllOverrides();
  }, [loadAllOverrides]);

  // 构建可用性映射
  useEffect(() => {
    const map: Record<string, boolean> = {};
    availableProcessors.forEach((p) => {
      map[p.id] = p.available;
    });
    setAvailabilities(map);
  }, [availableProcessors]);

  /** 设置默认处理器 */
  const handleSetDefault = useCallback(
    async (processorId: string) => {
      try {
        // 使用当前筛选的 feature，如果为 'all' 则默认 image_to_text
        const feature = activeFeature !== 'all' ? activeFeature : 'image_to_text';
        await runSetDefault({
          data: { feature, processorId },
        });
        setDefaultProcessor(processorId);
        message.success('默认处理器已更新');
      } catch {
        message.error('设置默认处理器失败');
      }
    },
    [runSetDefault, activeFeature],
  );

  /** 选择处理器 */
  const handleSelectProcessor = useCallback((processorId: string) => {
    setSelectedProcessorId(processorId);
  }, []);

  /** 切换功能筛选 */
  const handleFeatureChange = useCallback(
    (feature: FileProcessorFeature | 'all') => {
      setActiveFeature(feature);
      // 切换筛选时清空选中
      setSelectedProcessorId(null);
    },
    [],
  );

  /** 按功能筛选处理器列表 */
  const filteredProcessors =
    activeFeature === 'all'
      ? PRESETS_FILE_PROCESSORS
      : PRESETS_FILE_PROCESSORS.filter((p) =>
          p.capabilities.some((c) => c.feature === activeFeature),
        );

  // 自动选中第一个处理器
  useEffect(() => {
    if (!selectedProcessorId && filteredProcessors.length > 0) {
      setSelectedProcessorId(filteredProcessors[0].id);
    }
  }, [selectedProcessorId, filteredProcessors]);

  /** 当前选中的处理器 */
  const selectedProcessor = selectedProcessorId
    ? PRESETS_FILE_PROCESSORS.find((p) => p.id === selectedProcessorId) ?? null
    : null;

  return {
    defaultProcessor,
    activeFeature,
    selectedProcessor,
    selectedProcessorId,
    settingDefault,
    filteredProcessors,
    availabilities,
    loadingAvailability,
    overrides,
    saveApiKeys,
    saveCapabilityOverride,
    saveOptions,
    getMergedConfig,
    handleSetDefault,
    handleSelectProcessor,
    handleFeatureChange,
  };
}