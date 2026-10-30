// info 本地 API 网关配置面板（选择底层供应商 + 模型）
// info 网关模式将 baseUrl/apiKey 指向本地网关，真实 key 不落盘；底层供应商 id 记录于 config
import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Input, Select, Spin, Switch } from 'antd';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Modal } from '../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../utils/windowContainer';
import type { CliProviderConfig } from '../../../../../../../shared/types/codeCli';
import { CLI_MAX_CONTEXT_TOKENS } from '../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../shared/utils/launchParameters';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import type { ConfigEditModelMeta } from './ConfigEditPanel';

// info 提交参数（providerId 为底层真实供应商，modelId 为所选模型）
export interface GatewayConfigSubmitInput {
  modelId: string;
  providerId: string;
  config: Record<string, unknown>;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning）
  modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean; supportsImage?: boolean };
  // info 多模态（图片输入）开关（缺省不改写既有值）
  supportsImage?: boolean;
  // info 1M 上下文开关（true 时 modelMeta.contextWindow 提升至不低于 CLI_MAX_CONTEXT_TOKENS）
  maxContext?: boolean;
  // info 启动参数（trim 后随 partial 落入 providerConfig.parameters，空串表示清空）
  parameters?: string;
}

// info 网关配置面板接口
export interface GatewayConfigModalProps {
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
}

// info 表单区域容器
const FormSection = styled.div`
  margin-bottom: 16px;
`;

// info 字段标签
const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 面板说明
const Hint = styled.div`
  margin-bottom: 16px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
  line-height: 1.6;
`;

// info 供应商/模型下拉（占满整行，显式 string 泛型保持 onChange 推断）
const StyledSelect = styled(Select<string>)`
  width: 100%;
`;

// info 能力行（字段名居左、开关居右，覆盖 FieldLabel 下边距保持行内垂直居中）
const CapabilityRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;

  ${FieldLabel} {
    margin-bottom: 0;
  }
`;

// info 启动参数区域（位于能力开关行下方）
const ParameterField = styled.div`
  margin-top: 4px;
`;

/** 本地 API 网关配置面板 */
export function GatewayConfigModal({
  open,
  onClose,
  toolName,
  providers,
  providerConfig,
  models,
  modelFilter,
  isModelsLoading,
  onSubmit,
}: GatewayConfigModalProps) {
  // info 选中的底层供应商 id
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  // info 选中的模型 id
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  // info 校验错误提示
  const [configError, setConfigError] = useState('');
  // info 提交中
  const [submitting, setSubmitting] = useState(false);
  // info 多模态（图片输入）开关值
  const [supportsImage, setSupportsImage] = useState(false);
  // info 1M 上下文开关值
  const [maxContext, setMaxContext] = useState(false);
  // info 启动参数草稿（提交前 trim 校验）
  const [parameters, setParameters] = useState('');

  // info 面板打开/切换时初始化表单（回显已有 providerId 与 modelId）
  useEffect(() => {
    if (!open) return;
    const savedProviderId =
      typeof providerConfig?.config?.gatewayProviderId === 'string'
        ? providerConfig.config.gatewayProviderId
        : null;
    setSelectedProviderId(savedProviderId);
    setSelectedModelId(providerConfig?.modelId ?? null);
    // info 模型能力三字段回显当前网关提供商配置
    setSupportsImage(providerConfig?.supportsImage ?? false);
    setMaxContext(providerConfig?.maxContext === true);
    setParameters(providerConfig?.parameters ?? '');
    setConfigError('');
    setSubmitting(false);
  }, [open, providerConfig]);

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

  // info 提交表单：校验供应商 + 模型，成功后交给上层持久化
  const handleSubmit = async () => {
    if (!selectedProviderId) {
      setConfigError('请先选择底层供应商');
      return;
    }
    if (!selectedModelId) {
      setConfigError('请先选择模型');
      return;
    }
    // info 启动参数 trim 后非空需过安全白名单，非法直接中止提交
    const trimmedParameters = parameters.trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      setConfigError('启动参数包含不安全字符，请检查后重试');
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
        // info 模型能力三字段随提交落网关 providerConfig
        supportsImage,
        maxContext,
        parameters: trimmedParameters,
        ...(modelMeta
          ? {
              modelMeta: {
                modelLabel: modelMeta.name,
                // info 1M 上下文开启时取目录值与常量的较大者，避免缩短既有窗口
                contextWindow: maxContext
                  ? Math.max(
                      modelMeta.contextWindow ?? 0,
                      CLI_MAX_CONTEXT_TOKENS,
                    )
                  : modelMeta.contextWindow,
                supportsReasoning: modelMeta.supportsReasoning,
                // info 多模态以开关值为准，覆盖目录默认
                supportsImage,
              },
            }
          : {}),
      });
      onClose();
    } catch {
      setConfigError('保存失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={`配置 ${toolName} 本地网关`}
      mask={{ closable: false }}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={submitting}>
          取消
        </Button>,
        <Button key="save" type="primary" onClick={handleSubmit} loading={submitting}>
          保存
        </Button>,
      ]}
    >
      <Hint>通过本地 API 网关转发请求：真实 API Key 不会写入 CLI 配置文件，所有请求经网关按供应商协议转换后回源。</Hint>
      <FormSection>
        <FieldLabel>底层供应商</FieldLabel>
        {providerOptions.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            title="暂无可用供应商，请先在「模型」页面配置供应商"
          />
        ) : (
          <StyledSelect
            placeholder="请选择底层供应商"
            value={selectedProviderId ?? undefined}
            onChange={handleProviderChange}
            options={providerOptions}
            showSearch
            optionFilterProp="label"
          />
        )}
      </FormSection>
      <FormSection>
        <FieldLabel>模型</FieldLabel>
        {isModelsLoading ? (
          <Spin size="small" />
        ) : (
          <StyledSelect
            placeholder={selectedProviderId ? '请选择模型' : '请先选择底层供应商'}
            value={selectedModelId ?? undefined}
            onChange={(value: string) => {
              setSelectedModelId(value);
              setConfigError('');
            }}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
            disabled={!selectedProviderId}
          />
        )}
      </FormSection>
      {/* info 模型能力（多模态/1M 上下文开关 + 启动参数，随网关提供商配置持久化） */}
      <FormSection>
        <FieldLabel>模型能力</FieldLabel>
        <CapabilityRow>
          <FieldLabel>支持多模态（图片输入）</FieldLabel>
          <Switch
            size="small"
            checked={supportsImage}
            onChange={(checked) => {
              setSupportsImage(checked);
              setConfigError('');
            }}
            disabled={submitting}
          />
        </CapabilityRow>
        <CapabilityRow>
          <FieldLabel>启用 1M 上下文</FieldLabel>
          <Switch
            size="small"
            checked={maxContext}
            onChange={(checked) => {
              setMaxContext(checked);
              setConfigError('');
            }}
            disabled={submitting}
          />
        </CapabilityRow>
        <ParameterField>
          <FieldLabel>启动参数（可选）</FieldLabel>
          {/* info 启动参数输入（追加在启动命令后，随提供商配置自动携带） */}
          <Input
            value={parameters}
            placeholder="例如：--auto"
            onChange={(event) => {
              setParameters(event.target.value);
              setConfigError('');
            }}
            disabled={submitting}
          />
        </ParameterField>
      </FormSection>
      {configError && <Alert type="error" showIcon title={configError} />}
    </Modal>
  );
}
