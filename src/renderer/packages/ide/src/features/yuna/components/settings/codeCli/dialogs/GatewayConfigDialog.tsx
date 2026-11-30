// info 本地 API 网关配置弹窗（选择底层供应商 + 模型）
// info 网关模式将 baseUrl/apiKey 指向本地网关，真实 key 不落盘；底层供应商 id 记录于 config
import { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Select, Spin } from 'antd';
import { FontSize } from '../../../../../../styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';
import { useI18n } from '../../../../i18n';
import { CLI_MAX_CONTEXT_TOKENS } from '../../../../../../../../../../shared/types/codeCli';
import type { CliProviderConfig } from '../../../../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../../../../shared/utils/launchParameters';
import type { ProviderAccount } from '../../../../types/codeCli';
import { SettingsOverlayModal } from '../../SettingsOverlayShells';
import { FieldLabel, FormSection } from './configEdit.styles';
import { getPopupContainerOfTrigger } from './configEdit.utils';
import { ModelCapabilitiesFields } from './ModelCapabilitiesFields';
import type { ConfigEditModelMeta } from './configEdit.types';

// info 提交参数（providerId 为底层真实供应商，modelId 为所选模型）
export interface GatewayConfigSubmitInput {
  // info 所选模型 id
  modelId: string;
  // info 底层供应商 id
  providerId: string;
  // info 网关配置对象（记录 gatewayProviderId）
  config: Record<string, unknown>;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning）
  modelMeta?: {
    modelLabel?: string;
    contextWindow?: number;
    supportsReasoning?: boolean;
    supportsImage?: boolean;
  };
  // info 多模态开关值（写入 providerConfig.supportsImage）
  supportsImage?: boolean;
  // info 1M 上下文开关值（写入 providerConfig.maxContext）
  maxContext?: boolean;
  // info 启动参数（写入 providerConfig.parameters，空串表示清空）
  parameters?: string;
}

// info 网关配置弹窗接口
export interface GatewayConfigDialogProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具名称
  toolName: string;
  // info 候选底层供应商（已过滤 + 启用，不含虚拟条目）
  providers: ProviderAccount[];
  // info 网关已有配置（含 config.gatewayProviderId 记录）
  providerConfig?: CliProviderConfig;
  // info 模型列表（全量）
  models: ConfigEditModelMeta[];
  // info 模型过滤函数（按供应商生成过滤条件）
  modelFilter: (providerId: string) => (model: ConfigEditModelMeta) => boolean;
  // info 模型列表加载中
  isModelsLoading: boolean;
  // info 提交回调（上层负责持久化 + 写配置文件）
  onSubmit: (input: GatewayConfigSubmitInput) => Promise<void> | void;
  // info 弹窗挂载容器（独立窗口内挂到窗口容器，未传时走 antd 默认）
  containerEl?: HTMLElement | null;
}

// info 面板说明
const Hint = styled.div`
  margin-bottom: 16px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.6;
`;

// info 供应商/模型下拉（占满整行，显式 string 泛型保持 onChange 推断）
const StyledSelect = styled(Select<string>)`
  width: 100%;
`;

// info 本地 API 网关配置弹窗
export function GatewayConfigDialog({
  open,
  onClose,
  toolName,
  providers,
  providerConfig,
  models,
  modelFilter,
  isModelsLoading,
  onSubmit,
  containerEl,
}: GatewayConfigDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 选中的底层供应商 id
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  // info 选中的模型 id
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  // info 校验错误提示
  const [configError, setConfigError] = useState('');
  // info 提交中
  const [submitting, setSubmitting] = useState(false);
  // info 多模态开关值（初值 providerConfig.supportsImage）
  const [supportsImage, setSupportsImage] = useState(false);
  // info 1M 上下文开关值（初值 providerConfig.maxContext === true）
  const [maxContext, setMaxContext] = useState(false);
  // info 启动参数草稿值（初值 providerConfig.parameters）
  const [parameters, setParameters] = useState('');
  // info 最新网关供应商配置引用（effect 初始化读取，避免轮询换引用触发重置）
  const providerConfigRef = useRef(providerConfig);
  // info 每次渲染同步最新配置到 ref
  providerConfigRef.current = providerConfig;

  // info 弹窗打开时初始化表单（回显已有 providerId 与 modelId，关闭时保持状态语义不变）
  useEffect(() => {
    if (!open) return;
    // info 最新配置快照（打开瞬间读取，编辑态轮询换引用不再重置已选项）
    const latestConfig = providerConfigRef.current;
    // info 已保存的底层供应商 id（config.gatewayProviderId）
    const savedProviderId =
      typeof latestConfig?.config?.gatewayProviderId === 'string'
        ? latestConfig.config.gatewayProviderId
        : null;
    setSelectedProviderId(savedProviderId);
    setSelectedModelId(latestConfig?.modelId ?? null);
    setSupportsImage(latestConfig?.supportsImage ?? false);
    setMaxContext(latestConfig?.maxContext === true);
    setParameters(latestConfig?.parameters ?? '');
    setConfigError('');
    setSubmitting(false);
  }, [open]);

  // info 底层供应商选项（虚拟条目已由调用方剔除）
  const providerOptions = useMemo(
    () => providers.map((provider) => ({ label: provider.label, value: provider.id })),
    [providers],
  );

  // info 当前供应商可选的模型选项
  const modelOptions = useMemo(() => {
    if (!selectedProviderId) return [];
    return models
      .filter(modelFilter(selectedProviderId))
      .map((model) => ({ label: model.name, value: model.id }));
  }, [models, modelFilter, selectedProviderId]);

  // info 切换底层供应商时重置已选模型
  const handleProviderChange = (providerId: string) => {
    setSelectedProviderId(providerId);
    setSelectedModelId(null);
    setConfigError('');
  };

  // info 提交表单：校验供应商 + 模型 + 启动参数安全，成功后交给上层持久化
  const handleSubmit = async () => {
    if (!selectedProviderId) {
      setConfigError(t('settings.codeCli.dialog.gateway.selectProviderFirst'));
      return;
    }
    if (!selectedModelId) {
      setConfigError(t('settings.codeCli.dialog.selectModelFirst'));
      return;
    }
    // info 启动参数去空白后过白名单，不安全直接拦截（主进程启动器同源校验兜底）
    const trimmedParameters = parameters.trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      setConfigError(t('settings.codeCli.dialog.launch.parametersUnsafe'));
      return;
    }
    setSubmitting(true);
    try {
      // info 选中模型的元数据（模型目录透传，供后端写入 modelLabel/contextWindow/reasoning）
      const modelMeta = models.find((model) => model.id === selectedModelId);
      await onSubmit({
        modelId: selectedModelId,
        providerId: selectedProviderId,
        config: { gatewayProviderId: selectedProviderId },
        ...(modelMeta
          ? {
              modelMeta: {
                modelLabel: modelMeta.name,
                // info 1M 开关开启时取目录窗口与 1M 的较大者，关闭时保留目录原值
                contextWindow: maxContext
                  ? Math.max(modelMeta.contextWindow ?? 0, CLI_MAX_CONTEXT_TOKENS)
                  : modelMeta.contextWindow,
                supportsReasoning: modelMeta.supportsReasoning,
                // info 多模态以开关值为准（目录值仅作展示参考）
                supportsImage,
              },
            }
          : {}),
        // info 模型能力三字段随 partial 落 providerConfig
        supportsImage,
        maxContext,
        parameters: trimmedParameters,
      });
      onClose();
    } catch {
      setConfigError(t('settings.codeCli.dialog.saveFailedRetry'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SettingsOverlayModal
      open={open}
      onClose={onClose}
      title={t('settings.codeCli.dialog.gateway.title', { tool: toolName })}
      width={560}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button onClick={onClose} disabled={submitting}>
            {t('settings.codeCli.panel.cancelText')}
          </Button>
          <Button type="primary" onClick={handleSubmit} loading={submitting}>
            {t('settings.codeCli.dialog.save')}
          </Button>
        </div>
      }
    >
      <Hint>{t('settings.codeCli.dialog.gateway.hint')}</Hint>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.gateway.providerLabel')}</FieldLabel>
        {providerOptions.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            message={t('settings.codeCli.dialog.gateway.noProviders')}
          />
        ) : (
          <StyledSelect
            placeholder={t('settings.codeCli.dialog.gateway.providerPlaceholder')}
            value={selectedProviderId ?? undefined}
            onChange={handleProviderChange}
            options={providerOptions}
            showSearch
            optionFilterProp="label"
            getPopupContainer={getPopupContainerOfTrigger}
          />
        )}
      </FormSection>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.modelLabel')}</FieldLabel>
        {isModelsLoading ? (
          <Spin size="small" />
        ) : (
          <StyledSelect
            placeholder={
              selectedProviderId
                ? t('settings.codeCli.dialog.selectModelPlaceholder')
                : t('settings.codeCli.dialog.gateway.selectModelBlocked')
            }
            value={selectedModelId ?? undefined}
            onChange={(value: string) => {
              setSelectedModelId(value);
              setConfigError('');
            }}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
            disabled={!selectedProviderId}
            getPopupContainer={getPopupContainerOfTrigger}
          />
        )}
      </FormSection>
      {/* info 模型能力区（多模态/1M 上下文开关 + 启动参数，落 providerConfig 三字段） */}
      <ModelCapabilitiesFields
        supportsImage={supportsImage}
        maxContext={maxContext}
        parameters={parameters}
        onSupportsImageChange={(value) => {
          setSupportsImage(value);
          setConfigError('');
        }}
        onMaxContextChange={(value) => {
          setMaxContext(value);
          setConfigError('');
        }}
        onParametersChange={(value) => {
          setParameters(value);
          setConfigError('');
        }}
      />
      {configError && <Alert type="error" showIcon message={configError} />}
    </SettingsOverlayModal>
  );
}
