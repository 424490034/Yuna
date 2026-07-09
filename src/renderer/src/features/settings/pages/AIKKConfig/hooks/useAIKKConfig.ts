import { useState, useCallback, useEffect } from 'react';
import {
  useAIKKConfigGet,
  useAIKKConfigSet,
  useAIKKPersonalityOptions,
  useAIKKFilesExisting,
} from '../../../../../apis/ai/aiKK';
import type { AIKKConfig, PersonalityOption } from '../types';

const DEFAULT_CONFIG: AIKKConfig = {
  petName: '小助手',
  userName: '主人',
  personality: {
    preset: 'professional',
  },
};

/** aiKK 配置管理 Hook */
export function useAIKKConfig() {
  const [config, setConfig] = useState<AIKKConfig>(DEFAULT_CONFIG);
  const [personalityOptions, setPersonalityOptions] = useState<
    PersonalityOption[]
  >([]);
  const [existingFiles, setExistingFiles] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  /** API Hooks */
  const [{ data: configData }, configGetFetch] = useAIKKConfigGet();
  const [, configSetFetch] = useAIKKConfigSet();
  const [{ data: optionsData }, personalityOptionsFetch] =
    useAIKKPersonalityOptions();
  const [{ data: existingFilesData }, filesExistingFetch] =
    useAIKKFilesExisting();

  /** 加载配置 */
  const loadConfig = useCallback(async () => {
    try {
      setLoading(true);
      const result = await configGetFetch();
      if (result?.data) {
        setConfig(result.data);
      }
    } catch {
      // 加载配置失败时保持默认配置
    } finally {
      setLoading(false);
    }
  }, [configGetFetch]);

  /** 加载性格选项 */
  const loadPersonalityOptions = useCallback(async () => {
    try {
      const result = await personalityOptionsFetch();
      if (result?.data) {
        setPersonalityOptions(result.data);
      }
    } catch {
      // 加载性格选项失败时保持空数组
    }
  }, [personalityOptionsFetch]);

  /** 加载已存在的文件 */
  const loadExistingFiles = useCallback(async () => {
    try {
      const result = await filesExistingFetch();
      if (result?.data) {
        setExistingFiles(result.data);
      }
    } catch {
      // 加载文件列表失败时保持空数组
    }
  }, [filesExistingFetch]);

  /** 初始化加载 */
  useEffect(() => {
    loadConfig();
    loadPersonalityOptions();
    loadExistingFiles();
  }, [loadConfig, loadPersonalityOptions, loadExistingFiles]);

  /** 同步 configData 到 state */
  useEffect(() => {
    if (configData) {
      setConfig(configData);
    }
  }, [configData]);

  /** 同步 optionsData 到 state */
  useEffect(() => {
    if (optionsData) {
      setPersonalityOptions(optionsData);
    }
  }, [optionsData]);

  /** 同步 existingFilesData 到 state */
  useEffect(() => {
    if (existingFilesData) {
      setExistingFiles(existingFilesData);
    }
  }, [existingFilesData]);

  /** 保存配置 */
  const saveConfig = useCallback(
    async (newConfig: Partial<AIKKConfig>) => {
      setLoading(true);
      try {
        const result = await configSetFetch({ data: newConfig });
        if (result?.data) {
          setConfig(result.data);
          await loadExistingFiles();
          return { success: true };
        }
        return { success: false, error: '保存失败' };
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error);
        return { success: false, error: errorMessage };
      } finally {
        setLoading(false);
      }
    },
    [configSetFetch, loadExistingFiles],
  );

  /** 验证性格配置 */
  const validatePersonality = useCallback(
    (personality: AIKKConfig['personality']) => {
      if (personality.preset === 'custom') {
        if (
          !personality.customDescription ||
          !personality.customDescription.trim()
        ) {
          return { valid: false, error: '自定义性格需要填写描述' };
        }
        if (personality.customDescription.trim().length < 10) {
          return { valid: false, error: '自定义性格描述至少需要 10 个字符' };
        }
      }
      return { valid: true };
    },
    [],
  );

  return {
    config,
    setConfig,
    personalityOptions,
    existingFiles,
    loading,
    saveConfig,
    validatePersonality,
    loadConfig,
    loadExistingFiles,
  };
}
