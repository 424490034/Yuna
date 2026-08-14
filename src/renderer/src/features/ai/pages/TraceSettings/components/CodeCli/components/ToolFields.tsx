// info 编码 CLI 工具参数可视化表单（按工具渲染权限/推理/开关字段，basic 区）
// info 字段路径与后端 sanitize 白名单一致：直接写入 configBlob，由后端逐键校验注入
import { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Select, Switch } from 'antd';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import type { CodeCliId } from '../../../../../../../../../shared/types/codeCli';
import {
  CLAUDE_PERMISSION_MODES,
  CLAUDE_REASONING_EFFORTS,
  CLAUDE_TOGGLE_FIELDS,
  CODEX_PERMISSION_MODES,
  CODEX_REASONING_EFFORTS,
  GEMINI_APPROVAL_MODES,
  KIMI_PERMISSION_MODES,
  OPEN_CODE_PERMISSION_MODES,
  PERMISSION_MODE_OPTIONS,
  QWEN_APPROVAL_MODES,
  REASONING_EFFORT_OPTIONS,
} from '../constants/toolFields';

// info 工具参数表单接口
export interface ToolFieldsProps {
  // info 当前 CLI 工具
  cliTool: CodeCliId;
  // info 配置对象（configBlob）
  config: Record<string, unknown>;
  // info 变更回调（直接替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
}

// info 字段容器（一行两列，窄屏单列）
const FieldRow = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
`;

// info 字段组
const FieldGroup = styled.div`
  margin-bottom: 12px;
`;

// info 字段标签
const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 开关胶囊
const ToggleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
`;

// info 开关文本
const ToggleText = styled.span`
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
`;

// info 字段下拉（固定宽度，显式 string 泛型保持 onChange 推断）
const ToolSelect = styled(Select<string>)`
  width: 240px;
`;

// info 下拉字段（未选择显示占位）
function SelectField({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  value?: string;
  options: { label: string; value: string }[];
  placeholder: string;
  onChange: (value?: string) => void;
}) {
  return (
    <FieldGroup>
      <FieldLabel>{label}</FieldLabel>
      <ToolSelect
        placeholder={placeholder}
        allowClear
        value={value}
        onChange={(next: string) => onChange(next ?? undefined)}
        options={options}
      />
    </FieldGroup>
  );
}

// info 删除 config 键（值为空/未设置时移除，保持配置干净）
function withRemovedKey(config: Record<string, unknown>, key: string): Record<string, unknown> {
  const next = { ...config };
  delete next[key];
  return next;
}

// info 读取 config 的 env 段（非对象时返回空对象）
function readEnv(config: Record<string, unknown>): Record<string, unknown> {
  return config.env && typeof config.env === 'object' ? (config.env as Record<string, unknown>) : {};
}

// info 读取嵌套 section 值（非对象时返回空对象）
function readSection(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

// info Claude env 开关读回判定（兼容 cherry 字符串值与历史布尔值）
function isClaudeToggleActive(value: unknown, onValue: string): boolean {
  return value === onValue || value === true || value === 'true';
}

// info 更新嵌套 section 字段（Gemini/Qwen 的 general/tools 等层级）
function updateSectionField(
  config: Record<string, unknown>,
  section: string,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const next = { ...config };
  const sectionObj =
    next[section] && typeof next[section] === 'object'
      ? { ...(next[section] as Record<string, unknown>) }
      : {};
  if (value === undefined) delete sectionObj[key];
  else sectionObj[key] = value;
  if (Object.keys(sectionObj).length === 0) delete next[section];
  else next[section] = sectionObj;
  return next;
}

/** 编码 CLI 工具参数可视化表单 */
export function ToolFields({ cliTool, config, onChange }: ToolFieldsProps) {
  // info 工具字段更新辅助（undefined 时移除键）
  const updateField = useCallback(
    (key: string, value: unknown) => {
      const next = value === undefined ? withRemovedKey(config, key) : { ...config, [key]: value };
      onChange(next);
    },
    [config, onChange],
  );

  // info 布尔开关辅助（false 时移除键，保持白名单校验通过）
  const toggleField = useCallback(
    (key: string, active: boolean) => updateField(key, active ? true : undefined),
    [updateField],
  );

  // info env 段字段更新（undefined 时移除键并清理空 env 段）
  const updateEnvField = useCallback(
    (key: string, value: unknown) => {
      const nextEnv = { ...readEnv(config) };
      if (value === undefined) delete nextEnv[key];
      else nextEnv[key] = value;
      const next = { ...config };
      if (Object.keys(nextEnv).length > 0) next.env = nextEnv;
      else delete next.env;
      onChange(next);
    },
    [config, onChange],
  );

  // info Qwen 权限 autoMode 更新（保留 autoMode 其它键）
  const updateQwenAutoMode = useCallback(
    (active: boolean) => {
      const permissions = readSection(config.permissions);
      const nextAutoMode = { ...readSection(permissions.autoMode) };
      if (active) nextAutoMode.classifyAllShell = true;
      else delete nextAutoMode.classifyAllShell;
      const nextPermissions = { ...permissions };
      if (Object.keys(nextAutoMode).length > 0) nextPermissions.autoMode = nextAutoMode;
      else delete nextPermissions.autoMode;
      const next = { ...config };
      if (Object.keys(nextPermissions).length > 0) next.permissions = nextPermissions;
      else delete next.permissions;
      onChange(next);
    },
    [config, onChange],
  );

  // info 渲染 Codex 字段（权限 + 推理强度 + 三个开关）
  const renderCodex = useMemo(
    () => (
      <FieldRow>
        <SelectField
          label="权限模式"
          value={typeof config.permissionMode === 'string' ? config.permissionMode : undefined}
          placeholder="选择权限模式"
          options={CODEX_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => updateField('permissionMode', value)}
        />
        <SelectField
          label="推理强度"
          value={typeof config.reasoningEffort === 'string' ? config.reasoningEffort : undefined}
          placeholder="选择推理强度"
          options={CODEX_REASONING_EFFORTS.map((effort) => ({
            value: effort,
            label: REASONING_EFFORT_OPTIONS[effort] ?? effort,
          }))}
          onChange={(value) => updateField('reasoningEffort', value)}
        />
      </FieldRow>
    ),
    [config, updateField],
  );

  // info 渲染 Gemini 字段（审批模式 + 四个开关）
  const renderGemini = useMemo(() => {
    const general = readSection(config.general);
    const ui = readSection(config.ui);
    const privacy = readSection(config.privacy);
    return (
      <>
        <SelectField
          label="审批模式"
          value={
            config.general && typeof config.general === 'object'
              ? typeof (config.general as Record<string, unknown>).defaultApprovalMode === 'string'
                ? ((config.general as Record<string, unknown>).defaultApprovalMode as string)
                : undefined
              : undefined
          }
          placeholder="选择审批模式"
          options={GEMINI_APPROVAL_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => onChange(updateSectionField(config, 'general', 'defaultApprovalMode', value))}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={general.vimMode === true}
            onChange={(active) => onChange(updateSectionField(config, 'general', 'vimMode', active ? true : undefined))}
          />
          <ToggleText>Vim 模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={ui.hideBanner === true}
            onChange={(active) => onChange(updateSectionField(config, 'ui', 'hideBanner', active ? true : undefined))}
          />
          <ToggleText>隐藏横幅</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={privacy.usageStatisticsEnabled === false}
            onChange={(active) =>
              onChange(updateSectionField(config, 'privacy', 'usageStatisticsEnabled', active ? undefined : false))
            }
          />
          <ToggleText>禁用用量统计</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={readSection(general.checkpointing).enabled === true}
            onChange={(active) =>
              onChange(updateSectionField(config, 'general', 'checkpointing', active ? { enabled: true } : undefined))
            }
          />
          <ToggleText>会话检查点</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange]);

  // info 渲染 Qwen 字段（审批模式 + 五个开关）
  const renderQwen = useMemo(() => {
    const general = readSection(config.general);
    const ui = readSection(config.ui);
    const privacy = readSection(config.privacy);
    const permissions = readSection(config.permissions);
    const autoMode = readSection(permissions.autoMode);
    return (
      <>
        <SelectField
          label="审批模式"
          value={
            config.tools && typeof config.tools === 'object'
              ? typeof (config.tools as Record<string, unknown>).approvalMode === 'string'
                ? ((config.tools as Record<string, unknown>).approvalMode as string)
                : undefined
              : undefined
          }
          placeholder="选择审批模式"
          options={QWEN_APPROVAL_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => onChange(updateSectionField(config, 'tools', 'approvalMode', value))}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={general.vimMode === true}
            onChange={(active) => onChange(updateSectionField(config, 'general', 'vimMode', active ? true : undefined))}
          />
          <ToggleText>Vim 模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={ui.hideBanner === true}
            onChange={(active) => onChange(updateSectionField(config, 'ui', 'hideBanner', active ? true : undefined))}
          />
          <ToggleText>隐藏横幅</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={privacy.usageStatisticsEnabled === false}
            onChange={(active) =>
              onChange(updateSectionField(config, 'privacy', 'usageStatisticsEnabled', active ? undefined : false))
            }
          />
          <ToggleText>禁用用量统计</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={general.enableAutoUpdate === false}
            onChange={(active) =>
              onChange(updateSectionField(config, 'general', 'enableAutoUpdate', active ? undefined : false))
            }
          />
          <ToggleText>禁用自动更新</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={autoMode.classifyAllShell === true}
            onChange={(active) => updateQwenAutoMode(active)}
          />
          <ToggleText>分类全部 Shell 命令</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, updateQwenAutoMode]);

  // info 渲染 Kimi 字段（权限模式 + 五个开关）
  const renderKimi = useMemo(() => {
    const thinking = readSection(config.thinking);
    const background = readSection(config.background);
    const experimental = readSection(config.experimental);
    return (
      <>
        <SelectField
          label="权限模式"
          value={typeof config.default_permission_mode === 'string' ? config.default_permission_mode : undefined}
          placeholder="选择权限模式"
          options={KIMI_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => updateField('default_permission_mode', value)}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={config.default_plan_mode === true}
            onChange={(active) => toggleField('default_plan_mode', active)}
          />
          <ToggleText>计划模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.telemetry === false}
            onChange={(active) => updateField('telemetry', active ? undefined : false)}
          />
          <ToggleText>禁用遥测</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={thinking.enabled === true}
            onChange={(active) => onChange(updateSectionField(config, 'thinking', 'enabled', active ? true : undefined))}
          />
          <ToggleText>思考模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={experimental.micro_compaction === true}
            onChange={(active) =>
              onChange(updateSectionField(config, 'experimental', 'micro_compaction', active ? true : undefined))
            }
          />
          <ToggleText>微型压缩</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={background.keep_alive_on_exit === true}
            onChange={(active) =>
              onChange(updateSectionField(config, 'background', 'keep_alive_on_exit', active ? true : undefined))
            }
          />
          <ToggleText>退出后保持后台任务</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, toggleField, updateField]);

  // info 渲染 Claude 字段（权限模式 + 推理强度 + env 开关 + attribution 隐藏开关）
  const renderClaude = useMemo(
    () => {
      const env = readEnv(config);
      const permissions = readSection(config.permissions);
      const attribution = readSection(config.attribution);
      const hideAttribution = attribution.commit === '' && attribution.pr === '';
      return (
        <>
          <FieldRow>
            <SelectField
              label="权限模式"
              value={typeof permissions.defaultMode === 'string' ? permissions.defaultMode : undefined}
              placeholder="选择权限模式"
              options={CLAUDE_PERMISSION_MODES.map((mode) => ({
                value: mode,
                label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
              }))}
              onChange={(value) => onChange(updateSectionField(config, 'permissions', 'defaultMode', value))}
            />
            <SelectField
              label="推理强度"
              value={typeof config.effortLevel === 'string' ? config.effortLevel : undefined}
              placeholder="选择推理强度"
              options={CLAUDE_REASONING_EFFORTS.map((effort) => ({
                value: effort,
                label: REASONING_EFFORT_OPTIONS[effort] ?? effort,
              }))}
              onChange={(value) => updateField('effortLevel', value)}
            />
          </FieldRow>
          {CLAUDE_TOGGLE_FIELDS.map(({ envKey, label, onValue }) => (
            <ToggleRow key={envKey}>
              <Switch
                size="small"
                checked={isClaudeToggleActive(env[envKey], onValue)}
                onChange={(active) => updateEnvField(envKey, active ? onValue : undefined)}
              />
              <ToggleText>{label}</ToggleText>
            </ToggleRow>
          ))}
          <ToggleRow>
            <Switch
              size="small"
              checked={hideAttribution}
              onChange={(active) =>
                onChange(active ? { ...config, attribution: { commit: '', pr: '' } } : withRemovedKey(config, 'attribution'))
              }
            />
            <ToggleText>隐藏 commit/PR 署名</ToggleText>
          </ToggleRow>
        </>
      );
    },
    [config, onChange, updateEnvField, updateField],
  );

  // info 按工具分发渲染
  switch (cliTool) {
    case 'claude-code':
      return renderClaude;
    case 'openai-codex':
      return (
        <>
          {renderCodex}
          <ToggleRow>
            <Switch
              size="small"
              checked={config.goalMode === true}
              onChange={(active) => toggleField('goalMode', active)}
            />
            <ToggleText>目标模式</ToggleText>
          </ToggleRow>
          <ToggleRow>
            <Switch
              size="small"
              checked={config.remoteCompaction === true}
              onChange={(active) => toggleField('remoteCompaction', active)}
            />
            <ToggleText>远程压缩</ToggleText>
          </ToggleRow>
          <ToggleRow>
            <Switch
              size="small"
              checked={config.disableResponseStorage === true}
              onChange={(active) => toggleField('disableResponseStorage', active)}
            />
            <ToggleText>禁用响应存储</ToggleText>
          </ToggleRow>
        </>
      );
    case 'opencode':
      return (
        <>
          <SelectField
            label="权限模式"
            value={typeof config.permissionMode === 'string' ? config.permissionMode : undefined}
            placeholder="选择权限模式"
            options={OPEN_CODE_PERMISSION_MODES.map((mode) => ({
              value: mode,
              label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
            }))}
            onChange={(value) => updateField('permissionMode', value)}
          />
          <ToggleRow>
            <Switch
              size="small"
              checked={config.autoCompact === true}
              onChange={(active) => toggleField('autoCompact', active)}
            />
            <ToggleText>自动压缩</ToggleText>
          </ToggleRow>
          <ToggleRow>
            <Switch
              size="small"
              checked={readEnv(config).OPENCODE_REASONING === 'true'}
              onChange={(active) => updateEnvField('OPENCODE_REASONING', active ? 'true' : undefined)}
            />
            <ToggleText>启用推理</ToggleText>
          </ToggleRow>
        </>
      );
    case 'gemini-cli':
      return renderGemini;
    case 'qwen-code':
      return renderQwen;
    case 'kimi-code':
      return renderKimi;
    default:
      return null;
  }
}
