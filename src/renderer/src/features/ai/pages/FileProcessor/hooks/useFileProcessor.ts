import { useState, useCallback } from 'react';
import { message } from 'antd';
import { PRESETS_FILE_PROCESSORS } from '../../../../../../../shared/fileProcessingPresets';
import {
  useFileProcessorSetDefault,
  useFileProcessorConfig,
} from '../../../../../apis/aiRuntime/fileProcessor';
import { ConfigModalState, FileProcessorFeature } from '../types';

/** 文件处理器页面状态管理 hook */
export function useFileProcessor() {
  const [defaultProcessor, setDefaultProcessor] = useState<string>('system');
  const [activeFeature, setActiveFeature] = useState<
    FileProcessorFeature | 'all'
  >('all');
  const [configModal, setConfigModal] = useState<ConfigModalState>({
    open: false,
    processorId: '',
    processorName: '',
  });
  const [configValue, setConfigValue] = useState('');

  const [{ loading: settingDefault }, runSetDefault] =
    useFileProcessorSetDefault();
  const [{ loading: savingConfig }, runSaveConfig] = useFileProcessorConfig();

  /** 设置默认处理器 */
  const handleSetDefault = useCallback(
    async (processorId: string) => {
      try {
        await runSetDefault({
          data: { feature: 'image_to_text', processorId },
        });
        setDefaultProcessor(processorId);
        message.success('默认处理器已更新');
      } catch {
        message.error('设置默认处理器失败');
      }
    },
    [runSetDefault],
  );

  /** 打开配置弹窗 */
  const handleOpenConfig = useCallback(
    (processorId: string, processorName: string) => {
      setConfigValue(JSON.stringify({}, null, 2));
      setConfigModal({ open: true, processorId, processorName });
    },
    [],
  );

  /** 保存配置 */
  const handleSaveConfig = useCallback(async () => {
    try {
      const parsed = JSON.parse(configValue);
      await runSaveConfig({
        data: { processorId: configModal.processorId, config: parsed },
      });
      message.success('配置已保存');
      setConfigModal({ open: false, processorId: '', processorName: '' });
    } catch (err) {
      if (err instanceof SyntaxError) {
        message.error('JSON 格式错误，请检查');
      } else {
        message.error('保存配置失败');
      }
    }
  }, [configValue, configModal.processorId, runSaveConfig]);

  /** 关闭配置弹窗 */
  const handleCloseConfig = useCallback(() => {
    setConfigModal({ open: false, processorId: '', processorName: '' });
  }, []);

  /** 切换功能筛选 */
  const handleFeatureChange = useCallback(
    (feature: FileProcessorFeature | 'all') => {
      setActiveFeature(feature);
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

  return {
    defaultProcessor,
    setDefaultProcessor,
    activeFeature,
    configModal,
    configValue,
    setConfigValue,
    settingDefault,
    savingConfig,
    filteredProcessors,
    handleSetDefault,
    handleOpenConfig,
    handleSaveConfig,
    handleCloseConfig,
    handleFeatureChange,
  };
}
