import { t } from '../../../i18n';
import React, { useCallback, useState } from 'react';
import type {
  DownloadPluginConfig,
  DownloadPluginConfigValue,
  DownloadPluginDescriptor,
} from '../../../../../../../main/utils/downloadPlugins/types';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  DownloaderInput,
  DownloaderSelect,
  DownloaderSwitch,
  DownloaderTextarea,
} from '../../../components/ui/Form';
import { resolveFieldValue } from '../utils';
import {
  Actions,
  ConfigControl,
  ConfigHint,
  ConfigLabel,
  ConfigRow,
  ConfigText,
  Section,
  SectionTitle,
} from '../sectionStyles';

/** 插件配置表单属性 */
export interface PluginConfigFormProps {
  /** 插件描述 */
  plugin: DownloadPluginDescriptor;
  /** 是否保存中 */
  saving: boolean;
  /** 保存配置 */
  onSave: (config: DownloadPluginConfig) => void;
}

/**
 * 插件配置表单
 * @param props 表单属性
 * @returns 配置表单元素
 */
export const PluginConfigForm: React.FC<PluginConfigFormProps> = ({
  plugin,
  saving,
  onSave,
}: PluginConfigFormProps) => {
  const [draft, setDraft] = useState<DownloadPluginConfig>(() => ({
    ...plugin.config,
  }));

  /**
   * 更新字段值
   * @param key 字段键
   * @param value 字段值
   */
  const handleChange = useCallback(
    (key: string, value: DownloadPluginConfigValue) => {
      setDraft((previous) => ({ ...previous, [key]: value }));
    },
    [],
  );

  /**
   * 重置草稿
   */
  const handleReset = useCallback(() => {
    setDraft({ ...plugin.config });
  }, [plugin.config]);

  /**
   * 提交配置
   */
  const handleSave = useCallback(() => {
    onSave(draft);
  }, [draft, onSave]);

  return (
    <Section>
      <SectionTitle>{t("Configuration")}</SectionTitle>
      {plugin.configFields.map((field) => {
        const value = resolveFieldValue(field, draft);
        return (
          <ConfigRow key={field.key}>
            <ConfigText>
              <ConfigLabel>{field.label}</ConfigLabel>
              <ConfigHint>{field.description}</ConfigHint>
            </ConfigText>
            <ConfigControl>
              {field.type === 'boolean' ? (
                <DownloaderSwitch
                  checked={value === true}
                  ariaLabel={field.label}
                  onChange={(checked) => handleChange(field.key, checked)}
                />
              ) : null}
              {field.type === 'text' ? (
                <DownloaderTextarea
                  value={String(value)}
                  placeholder={field.placeholder}
                  onChange={(event) =>
                    handleChange(field.key, event.target.value)
                  }
                />
              ) : null}
              {field.type === 'number' ? (
                <DownloaderInput
                  type="number"
                  value={String(value)}
                  min={field.min}
                  max={field.max}
                  placeholder={field.placeholder}
                  onChange={(event) =>
                    handleChange(field.key, Number(event.target.value))
                  }
                />
              ) : null}
              {field.type === 'string' ? (
                <DownloaderInput
                  value={String(value)}
                  placeholder={field.placeholder}
                  onChange={(event) =>
                    handleChange(field.key, event.target.value)
                  }
                />
              ) : null}
              {field.type === 'select' ? (
                <DownloaderSelect
                  value={String(value)}
                  options={field.options ?? []}
                  onChange={(event) =>
                    handleChange(field.key, event.target.value)
                  }
                />
              ) : null}
            </ConfigControl>
          </ConfigRow>
        );
      })}
      <Actions>
        <DownloaderButton
          variant="ghost"
          size="sm"
          disabled={saving}
          onClick={handleReset}
        >
          {t("Reset")}
        </DownloaderButton>
        <DownloaderButton
          variant="primary"
          size="sm"
          loading={saving}
          onClick={handleSave}
        >
          {t("Save")}
        </DownloaderButton>
      </Actions>
    </Section>
  );
};
