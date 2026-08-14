// info 编码 CLI 配置编辑面板（模型选择 + 模型模式切换 + 工具参数可视化表单 + raw JSON 视图）
import { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Alert, Button, Input, Modal, Segmented, Select, Spin } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import type {
  CliProviderConfig,
  CodeCliId,
} from '../../../../../../../../../shared/types/codeCli';
import { PROVIDERLESS_CLI_TOOLS } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../features/openclaw/lib/providers';
import { hasToolFields } from '../constants/toolFields';
import {
  hasClaudeDetailedModels,
  stripClaudeDetailedModels,
} from '../constants/claudeModels';
import { RawConfigEditor } from './RawConfigEditor';
import { ToolFields } from './ToolFields';
import { ClaudeRoleModelFields } from './ClaudeRoleModelFields';

// info Claude 模型模式（common 主模型 / detailed 角色模型）
type ClaudeModelMode = 'common' | 'detailed';

// info 模型元信息（模型选择器下拉项，来源 useConfigMetadata.models）
export interface ConfigEditModelMeta {
  id: string;
  name: string;
  providerId: string;
  // info 模型类型（网关目录透传，非对话模型已由 makeModelFilter 排除）
  type?: string;
  // info 上下文窗口（提交时透传 modelMeta）
  contextWindow?: number;
  // info 是否支持推理（提交时透传 modelMeta）
  supportsReasoning?: boolean;
}

// info 提交参数
export interface ConfigEditSubmitInput {
  // info 主模型 id（detailed 模式为 null，不写主模型）
  modelId: string | null;
  config: Record<string, unknown>;
  // info 模型元数据（模型目录透传，后端写入 modelLabel/contextWindow/reasoning）
  modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean };
}

// info 配置编辑面板接口
export interface ConfigEditPanelProps {
  // info 是否可见
  open: boolean;
  // info 关闭回调
  onClose: () => void;
  // info 工具名称
  toolName: string;
  // info 当前 CLI 工具（工具参数表单按工具渲染）
  cliTool: CodeCliId;
  // info 正在编辑的供应商
  provider: ProviderAccount | null;
  // info 该供应商已有配置
  providerConfig?: CliProviderConfig;
  // info 模型列表（全量）
  models: ConfigEditModelMeta[];
  // info 模型过滤函数（按供应商生成过滤条件）
  modelFilter: (providerId: string) => (model: ConfigEditModelMeta) => boolean;
  // info 模型列表加载中
  isModelsLoading: boolean;
  // info 提交回调（上层负责持久化 + 写配置文件）
  onSubmit: (input: ConfigEditSubmitInput) => Promise<void> | void;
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

// info 模型区域头部（标题 + 模式切换）
const ModeHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;

  ${FieldLabel} {
    margin-bottom: 0;
  }
`;

// info 参数编辑文本框
const ConfigEditor = styled(Input.TextArea)`
  font-family: monospace;
  font-size: ${FontSize.XSmall};
`;

// info 模型下拉（占满整行，显式 string 泛型保持 onChange 推断）
const StyledSelect = styled(Select<string>)`
  width: 100%;
`;

// info 解析 raw 配置 JSON（空文本返回空对象，非法返回 null）
function parseRawConfig(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

/** 编码 CLI 配置编辑面板 */
export function ConfigEditPanel({
  open,
  onClose,
  toolName,
  cliTool,
  provider,
  providerConfig,
  models,
  modelFilter,
  isModelsLoading,
  onSubmit,
}: ConfigEditPanelProps) {
  // info 选中的模型 id
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  // info Claude 模型模式（common 主模型 / detailed 角色模型；初始按已有配置是否含角色模型判定）
  const [claudeModelMode, setClaudeModelMode] = useState<ClaudeModelMode>('common');
  // info 工具参数配置对象（可视化表单 + raw JSON 视图双向同步的单一数据源）
  const [config, setConfig] = useState<Record<string, unknown>>({});
  // info raw 参数 JSON 文本（可视化表单变更时同步刷新）
  const [rawConfig, setRawConfig] = useState('');
  // info 校验错误提示
  const [configError, setConfigError] = useState('');
  // info 提交中
  const [submitting, setSubmitting] = useState(false);
  // info raw 文件编辑器可见（仅文件配置类工具）
  const [rawEditorOpen, setRawEditorOpen] = useState(false);

  // info 是否 Claude 工具（模型模式切换仅 Claude 展示）
  const isClaudeTool = cliTool === 'claude-code';

  // info 面板打开/切换供应商时初始化表单
  useEffect(() => {
    if (!open || !provider) return;
    const initial = providerConfig?.config ?? {};
    setSelectedModelId(providerConfig?.modelId ?? null);
    setClaudeModelMode(isClaudeTool && hasClaudeDetailedModels(initial) ? 'detailed' : 'common');
    setConfig(initial);
    setRawConfig(JSON.stringify(initial, null, 2));
    setConfigError('');
    setSubmitting(false);
  }, [open, provider?.id, isClaudeTool]); // eslint-disable-line react-hooks/exhaustive-deps

  // info 当前供应商可选的模型选项
  const modelOptions = useMemo(() => {
    if (!provider) return [];
    return models
      .filter(modelFilter(provider.id))
      .map((model) => ({ label: model.name, value: model.id }));
  }, [models, modelFilter, provider]);

  // info 工具参数表单变更：更新配置并同步 raw JSON 视图
  const handleToolFieldsChange = (next: Record<string, unknown>) => {
    setConfig(next);
    setRawConfig(JSON.stringify(next, null, 2));
    setConfigError('');
  };

  // info raw JSON 失焦：合法 JSON 回写配置（非法保留文本并提示）
  const handleRawBlur = () => {
    const parsed = parseRawConfig(rawConfig);
    if (parsed === null) {
      setConfigError('参数 JSON 格式不合法，请检查后重试');
      return;
    }
    setConfig(parsed);
    setConfigError('');
  };

  // info 提交表单：common 模式需主模型并剥离角色模型键；detailed 模式需至少一个角色模型且不写主模型
  const handleSubmit = async () => {
    const isDetailed = isClaudeTool && claudeModelMode === 'detailed';
    if (isDetailed) {
      if (!hasClaudeDetailedModels(config)) {
        setConfigError('请至少配置一个角色模型');
        return;
      }
    } else if (!selectedModelId) {
      setConfigError('请先选择模型');
      return;
    }
    const parsed = parseRawConfig(rawConfig);
    if (!parsed) {
      setConfigError('参数 JSON 格式不合法，请检查后重试');
      return;
    }
    setSubmitting(true);
    try {
      // info common 模式提交剥离角色模型 env 键，保持配置文件主模型语义
      const nextConfig = isDetailed ? parsed : stripClaudeDetailedModels(parsed);
      // info 选中模型的元数据（模型目录透传，供后端写入 modelLabel/contextWindow/reasoning）
      const modelMeta = isDetailed
        ? undefined
        : models.find((model) => model.id === selectedModelId);
      await onSubmit({
        modelId: isDetailed ? null : selectedModelId,
        config: nextConfig,
        ...(modelMeta
          ? {
              modelMeta: {
                modelLabel: modelMeta.name,
                contextWindow: modelMeta.contextWindow,
                supportsReasoning: modelMeta.supportsReasoning,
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
      title={`配置 ${toolName} 模型`}
      maskClosable={false}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={submitting}>
          取消
        </Button>,
        <Button key="save" type="primary" onClick={handleSubmit} loading={submitting}>
          保存
        </Button>,
      ]}
      getContainer={() => document.getElementById('ai-content-wrapper')!}
    >
      <FormSection>
        {/* info Claude 模型模式切换（common 主模型 / detailed 角色模型） */}
        <ModeHeader>
          <FieldLabel>模型</FieldLabel>
          {isClaudeTool && (
            <Segmented<ClaudeModelMode>
              size="small"
              value={claudeModelMode}
              onChange={(mode) => {
                setClaudeModelMode(mode);
                setConfigError('');
              }}
              options={[
                { label: '单一模型', value: 'common' },
                { label: '角色模型', value: 'detailed' },
              ]}
            />
          )}
        </ModeHeader>
        {isModelsLoading ? (
          <Spin size="small" />
        ) : isClaudeTool && claudeModelMode === 'detailed' ? (
          <ClaudeRoleModelFields
            config={config}
            models={models}
            modelFilter={provider ? modelFilter(provider.id) : () => false}
            onChange={handleToolFieldsChange}
          />
        ) : (
          <StyledSelect
            placeholder="请选择模型"
            value={selectedModelId ?? undefined}
            onChange={(value) => {
              setSelectedModelId(value);
              setConfigError('');
            }}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
          />
        )}
      </FormSection>
      {/* info 工具参数可视化表单（按工具渲染权限/推理/开关字段） */}
      {hasToolFields(cliTool) && (
        <FormSection>
          <FieldLabel>工具参数</FieldLabel>
          <ToolFields cliTool={cliTool} config={config} onChange={handleToolFieldsChange} />
        </FormSection>
      )}
      <FormSection>
        <FieldLabel>额外参数（可选，JSON 格式）</FieldLabel>
        <ConfigEditor
          rows={5}
          value={rawConfig}
          onChange={(event) => setRawConfig(event.target.value)}
          onBlur={handleRawBlur}
          placeholder='例如：{"dangerouslySkipPermissions": true}'
        />
      </FormSection>
      {/* info raw 多文件编辑入口（文件配置类工具） */}
      {!PROVIDERLESS_CLI_TOOLS.has(cliTool) && (
        <Button size="small" icon={<FileTextOutlined />} onClick={() => setRawEditorOpen(true)}>
          编辑配置文件
        </Button>
      )}
      {configError && <Alert type="error" showIcon message={configError} />}
      {/* info raw 配置文件编辑器（嵌套 Modal，保存后关闭） */}
      {rawEditorOpen && (
        <RawConfigEditor
          open
          onClose={() => setRawEditorOpen(false)}
          toolId={cliTool}
          toolName={toolName}
        />
      )}
    </Modal>
  );
}
