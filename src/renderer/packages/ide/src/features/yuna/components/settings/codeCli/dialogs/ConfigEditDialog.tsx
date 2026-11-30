// info 编码 CLI 配置编辑弹窗（模型选择 + 模型模式切换 + 工具参数可视化表单 + raw JSON 视图）
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Segmented, Spin } from 'antd';
import { FileTextOutlined } from '@ant-design/icons';
import { isFileConfiguredCli } from '../../../../../../../../../../shared/types/codeCli';
import { hasToolFields } from '../toolFields';
import { hasClaudeDetailedModels } from '../claudeModels';
import { useI18n } from '../../../../i18n';
import { useConfigEditSubmit } from './configEdit.hooks';
import { RawConfigEditor } from './RawConfigEditor';
import { ToolParamsSection } from './ToolParamsSection';
import { ClaudeRoleModelFields } from './claudeRoleModelFields';
import { ModelCapabilitiesFields } from './ModelCapabilitiesFields';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';
import {
  ConfigEditor,
  FieldLabel,
  FormSection,
  ModeHeader,
  StyledSelect,
} from './configEdit.styles';
import { getPopupContainerOfTrigger, parseRawConfig } from './configEdit.utils';
import type { ClaudeModelMode, ConfigEditDialogProps } from './configEdit.types';

// info Claude 模型模式选项 key 前缀
const MODE_KEY_PREFIX = 'settings.codeCli.dialog.mode.';

// info 编码 CLI 配置编辑弹窗
export function ConfigEditDialog({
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
  containerEl,
}: ConfigEditDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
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
  // info 多模态开关值（初值 providerConfig.supportsImage，缺省回落目录值）
  const [supportsImage, setSupportsImage] = useState(false);
  // info 1M 上下文开关值（初值 providerConfig.maxContext === true）
  const [maxContext, setMaxContext] = useState(false);
  // info 启动参数草稿值（初值 providerConfig.parameters）
  const [parameters, setParameters] = useState('');

  // info 是否 Claude 工具（模型模式切换仅 Claude 展示）
  const isClaudeTool = cliTool === 'claude-code';
  // info 供应商 id（弹窗初始化的触发键）
  const providerKey = provider?.id ?? null;
  // info 最新供应商配置引用（effect 初始化读取，避免对象身份变化触发重置）
  const providerConfigRef = useRef(providerConfig);
  providerConfigRef.current = providerConfig;
  // info 最新模型目录引用（初始化回落目录 supportsImage 时读取，避免加载完成触发重置）
  const modelsRef = useRef(models);
  modelsRef.current = models;

  // info 弹窗打开/切换供应商时初始化表单
  useEffect(() => {
    if (!open || !providerKey) return;
    // info 最新供应商配置快照
    const latestConfig = providerConfigRef.current;
    // info 已有配置对象
    const initial = latestConfig?.config ?? {};
    // info 已保存主模型的目录元数据（supportsImage 初值兜底来源）
    const catalogMeta = modelsRef.current.find(
      (model) => model.id === latestConfig?.modelId,
    );
    setSelectedModelId(latestConfig?.modelId ?? null);
    setClaudeModelMode(
      isClaudeTool && hasClaudeDetailedModels(initial) ? 'detailed' : 'common',
    );
    setConfig(initial);
    setRawConfig(JSON.stringify(initial, null, 2));
    setSupportsImage(latestConfig?.supportsImage ?? catalogMeta?.supportsImage ?? false);
    setMaxContext(latestConfig?.maxContext === true);
    setParameters(latestConfig?.parameters ?? '');
    setConfigError('');
    setSubmitting(false);
    setRawEditorOpen(false);
  }, [open, providerKey, isClaudeTool]);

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
    // info 解析 raw 文本
    const parsed = parseRawConfig(rawConfig);
    if (parsed === null) {
      setConfigError(t('settings.codeCli.dialog.invalidJson'));
      return;
    }
    setConfig(parsed);
    setConfigError('');
  };

  // info 提交处理函数（校验/模式剥离/模型元数据/模型能力字段透传逻辑见 configEdit.hooks）
  const handleSubmit = useConfigEditSubmit({
    isClaudeTool,
    claudeModelMode,
    config,
    rawConfig,
    selectedModelId,
    models,
    supportsImage,
    maxContext,
    parameters,
    onSubmit,
    setConfigError,
    setSubmitting,
    onClose,
  });

  return (
    <SettingsOverlayDrawer
      open={open}
      onClose={onClose}
      title={t('settings.codeCli.dialog.title', { tool: toolName })}
      width={640}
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
      <FormSection>
        {/* info Claude 模型模式切换（common 主模型 / detailed 角色模型） */}
        <ModeHeader>
          <FieldLabel>{t('settings.codeCli.dialog.modelLabel')}</FieldLabel>
          {isClaudeTool && (
            <Segmented<ClaudeModelMode>
              size="small"
              value={claudeModelMode}
              onChange={(mode) => {
                setClaudeModelMode(mode);
                setConfigError('');
              }}
              options={[
                { label: t(`${MODE_KEY_PREFIX}common`), value: 'common' },
                { label: t(`${MODE_KEY_PREFIX}detailed`), value: 'detailed' },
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
            placeholder={t('settings.codeCli.dialog.selectModelPlaceholder')}
            value={selectedModelId ?? undefined}
            onChange={(value) => {
              setSelectedModelId(value);
              setConfigError('');
            }}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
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
      {/* info 工具参数可视化表单（按工具渲染权限/推理/开关字段；foreign 模式锁定，raw 编辑不受影响） */}
      {hasToolFields(cliTool) && (
        <ToolParamsSection
          cliTool={cliTool}
          config={config}
          onChange={handleToolFieldsChange}
          foreignLocked={foreignLocked}
        />
      )}
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.extraParamsLabel')}</FieldLabel>
        <ConfigEditor
          rows={5}
          value={rawConfig}
          onChange={(event) => setRawConfig(event.target.value)}
          onBlur={handleRawBlur}
          placeholder={t('settings.codeCli.dialog.extraParamsPlaceholder')}
        />
      </FormSection>
      {/* info raw 多文件编辑入口（仅文件配置类工具；DSH 等托管服务无受管配置文件） */}
      {isFileConfiguredCli(cliTool) && (
        <Button
          size="small"
          icon={<FileTextOutlined />}
          onClick={() => setRawEditorOpen(true)}
        >
          {t('settings.codeCli.dialog.editConfigFile')}
        </Button>
      )}
      {configError && <Alert type="error" showIcon message={configError} />}
      {/* info raw 配置文件编辑器（嵌套弹窗，保存后关闭） */}
      {rawEditorOpen && (
        <RawConfigEditor
          open
          onClose={() => setRawEditorOpen(false)}
          toolId={cliTool}
          toolName={toolName}
          containerEl={containerEl}
        />
      )}
    </SettingsOverlayDrawer>
  );
}

export type {
  ClaudeModelMode,
  ConfigEditModelMeta,
  ConfigEditSubmitInput,
  ConfigEditDialogProps,
} from './configEdit.types';
