// info 模型能力配置区（多模态/1M 上下文开关 + 启动参数输入，配置编辑与网关弹窗共用）
import { Input, Switch } from 'antd';
import { useI18n } from '../../../../i18n';
import { CapabilityHint, CapabilityRow, CapabilityText, FieldLabel, FormSection } from './configEdit.styles';

// info 模型能力配置区接口
export interface ModelCapabilitiesFieldsProps {
  // info 多模态开关值
  supportsImage: boolean;
  // info 1M 上下文开关值
  maxContext: boolean;
  // info 启动参数草稿值
  parameters: string;
  // info 多模态开关变更回调
  onSupportsImageChange: (value: boolean) => void;
  // info 1M 上下文开关变更回调
  onMaxContextChange: (value: boolean) => void;
  // info 启动参数变更回调
  onParametersChange: (value: string) => void;
}

// info 模型能力配置区（多模态/1M 上下文开关 + 启动参数输入）
export function ModelCapabilitiesFields({
  supportsImage,
  maxContext,
  parameters,
  onSupportsImageChange,
  onMaxContextChange,
  onParametersChange,
}: ModelCapabilitiesFieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();

  return (
    <FormSection>
      <FieldLabel>{t('settings.codeCli.dialog.capabilitiesSectionLabel')}</FieldLabel>
      {/* info 多模态开关（图像输入能力，实际生效由提供商配置决定） */}
      <CapabilityRow>
        <CapabilityText>
          <FieldLabel>{t('settings.codeCli.dialog.supportsImageLabel')}</FieldLabel>
          <CapabilityHint>{t('settings.codeCli.dialog.supportsImageHint')}</CapabilityHint>
        </CapabilityText>
        <Switch
          checked={supportsImage}
          onChange={onSupportsImageChange}
          aria-label={t('settings.codeCli.dialog.supportsImageLabel')}
        />
      </CapabilityRow>
      {/* info 1M 上下文开关（提交时取目录 contextWindow 与 1M 的较大者） */}
      <CapabilityRow>
        <CapabilityText>
          <FieldLabel>{t('settings.codeCli.dialog.maxContextLabel')}</FieldLabel>
          <CapabilityHint>{t('settings.codeCli.dialog.maxContextHint')}</CapabilityHint>
        </CapabilityText>
        <Switch
          checked={maxContext}
          onChange={onMaxContextChange}
          aria-label={t('settings.codeCli.dialog.maxContextLabel')}
        />
      </CapabilityRow>
      {/* info 启动参数输入（追加在启动命令后，空串表示未配置） */}
      <div>
        <FieldLabel>{t('settings.codeCli.dialog.launch.parametersLabel')}</FieldLabel>
        <Input
          value={parameters}
          placeholder={t('settings.codeCli.dialog.launch.parametersPlaceholder')}
          onChange={(event) => onParametersChange(event.target.value)}
        />
      </div>
    </FormSection>
  );
}
