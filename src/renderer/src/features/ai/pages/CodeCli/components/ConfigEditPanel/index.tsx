// info 编码 CLI 配置编辑面板（模型选择 + 模型能力开关 + 模型模式切换 + 工具参数可视化表单 + raw JSON 视图）
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Input, Segmented, Spin, Switch } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import { CLI_MAX_CONTEXT_TOKENS, isFileConfiguredCli } from '../../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../../shared/utils/launchParameters';
import { hasToolFields } from '../../constants/toolFields';
import {
  hasClaudeDetailedModels,
  stripClaudeDetailedModels,
} from '../../constants/claudeModels';
import { Modal } from '../../../../../../components/Modal';
import { getAiWindowContainer } from '../../../../../../utils/windowContainer';
import { RawConfigEditor } from '../RawConfigEditor';
import { ToolFields } from '../ToolFields';
import { ClaudeRoleModelFields } from '../ClaudeRoleModelFields';
import {
  CapabilityRow,
  ConfigEditor,
  FieldLabel,
  ForeignAlertWrap,
  FormSection,
  LockedFields,
  ModeHeader,
  ParameterField,
  StyledSelect,
} from './styles';
import type { ClaudeModelMode, ConfigEditPanelProps } from './types';
import { parseRawConfig } from './utils';

export type {
  ConfigEditModelMeta,
  ConfigEditSubmitInput,
  ClaudeModelMode,
  ConfigEditPanelProps,
} from './types';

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
  foreignLocked = false,
}: ConfigEditPanelProps) {
  // info 选中的模型 id
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  // info Claude 模型模式（common 主模型 / detailed 角色模型；初始按已有配置是否含角色模型判定）
  const [claudeModelMode, setClaudeModelMode] =
    useState<ClaudeModelMode>('common');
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
  // info 多模态（图片输入）开关值
  const [supportsImage, setSupportsImage] = useState(false);
  // info 1M 上下文开关值
  const [maxContext, setMaxContext] = useState(false);
  // info 启动参数草稿（提交前 trim 校验）
  const [parameters, setParameters] = useState('');
  // info 多模态开关是否已被用户显式切换（显式后切换模型不再覆盖）
  const supportsImageTouchedRef = useRef(false);

  // info 是否 Claude 工具（模型模式切换仅 Claude 展示）
  const isClaudeTool = cliTool === 'claude-code';

  // info 面板打开/切换供应商时初始化表单
  useEffect(() => {
    if (!open || !provider) return;
    const initial = providerConfig?.config ?? {};
    setSelectedModelId(providerConfig?.modelId ?? null);
    setClaudeModelMode(
      isClaudeTool && hasClaudeDetailedModels(initial) ? 'detailed' : 'common',
    );
    setConfig(initial);
    setRawConfig(JSON.stringify(initial, null, 2));
    // info 目录中既有模型的多模态能力（配置未显式设置时的初值兜底）
    const catalogSupportsImage =
      models.find((model) => model.id === providerConfig?.modelId)
        ?.supportsImage ?? false;
    setSupportsImage(providerConfig?.supportsImage ?? catalogSupportsImage);
    setMaxContext(providerConfig?.maxContext === true);
    setParameters(providerConfig?.parameters ?? '');
    // info 配置显式携带开关值时视为已设置，切换模型不覆盖
    supportsImageTouchedRef.current = providerConfig?.supportsImage !== undefined;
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

  // info 多模态开关切换（记录显式设置，后续切换模型不再覆盖）
  const handleSupportsImageChange = (checked: boolean) => {
    supportsImageTouchedRef.current = true;
    setSupportsImage(checked);
    setConfigError('');
  };

  // info 1M 上下文开关切换
  const handleMaxContextChange = (checked: boolean) => {
    setMaxContext(checked);
    setConfigError('');
  };

  // info 模型切换：多模态未显式设置时按新模型目录能力刷新开关
  const handleModelChange = (value: string) => {
    setSelectedModelId(value);
    if (!supportsImageTouchedRef.current) {
      setSupportsImage(
        models.find((model) => model.id === value)?.supportsImage ?? false,
      );
    }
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
    // info 启动参数 trim 后非空需过安全白名单，非法直接中止提交
    const trimmedParameters = parameters.trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      setConfigError('启动参数包含不安全字符，请检查后重试');
      return;
    }
    setSubmitting(true);
    try {
      // info common 模式提交剥离角色模型 env 键，保持配置文件主模型语义
      const nextConfig = isDetailed
        ? parsed
        : stripClaudeDetailedModels(parsed);
      // info 选中模型的元数据（模型目录透传，供后端写入 modelLabel/contextWindow/reasoning）
      const modelMeta = isDetailed
        ? undefined
        : models.find((model) => model.id === selectedModelId);
      await onSubmit({
        modelId: isDetailed ? null : selectedModelId,
        config: nextConfig,
        // info detailed 模式显式传 noPrimaryModel，后端跳过主模型回退/校验（角色模型写 env）
        noPrimaryModel: isDetailed || undefined,
        // info 模型能力三字段随提交落 providerConfig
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
      title={`配置 ${toolName} 模型`}
      mask={{ closable: false }}
      getContainer={() => getAiWindowContainer()}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={submitting}>
          取消
        </Button>,
        <Button
          key="save"
          type="primary"
          onClick={handleSubmit}
          loading={submitting}
        >
          保存
        </Button>,
      ]}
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
            onChange={handleModelChange}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
          />
        )}
      </FormSection>
      {/* info 模型能力（多模态/1M 上下文开关 + 启动参数，随提供商配置持久化） */}
      <FormSection>
        <FieldLabel>模型能力</FieldLabel>
        <CapabilityRow>
          <FieldLabel>支持多模态（图片输入）</FieldLabel>
          <Switch
            size="small"
            checked={supportsImage}
            onChange={handleSupportsImageChange}
            disabled={submitting}
          />
        </CapabilityRow>
        <CapabilityRow>
          <FieldLabel>启用 1M 上下文</FieldLabel>
          <Switch
            size="small"
            checked={maxContext}
            onChange={handleMaxContextChange}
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
      {/* info 工具参数可视化表单（按工具渲染权限/推理/开关字段；foreign 模式锁定，raw 编辑不受影响） */}
      {hasToolFields(cliTool) && (
        <FormSection>
          <FieldLabel>工具参数</FieldLabel>
          {foreignLocked && (
            <ForeignAlertWrap>
              <Alert
                type="warning"
                showIcon
                title="磁盘配置与当前所选不一致，已锁定工具参数，选择模型后解锁"
              />
            </ForeignAlertWrap>
          )}
          {foreignLocked ? (
            <LockedFields aria-disabled="true">
              <ToolFields
                cliTool={cliTool}
                config={config}
                onChange={handleToolFieldsChange}
              />
            </LockedFields>
          ) : (
            <ToolFields
              cliTool={cliTool}
              config={config}
              onChange={handleToolFieldsChange}
            />
          )}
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
      {/* info raw 多文件编辑入口（仅文件配置类工具；DSH 等托管服务无受管配置文件） */}
      {isFileConfiguredCli(cliTool) && (
        <Button
          size="small"
          icon={<FileTextOutlined />}
          onClick={() => setRawEditorOpen(true)}
        >
          编辑配置文件
        </Button>
      )}
      {configError && <Alert type="error" showIcon title={configError} />}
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
