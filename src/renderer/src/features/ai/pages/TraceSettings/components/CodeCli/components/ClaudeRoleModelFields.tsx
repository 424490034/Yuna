// info Claude detailed 模式角色模型选择区（5 角色下拉 + 1M context 复选框）
import { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Checkbox, Select } from 'antd';
import { Color } from '../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../styles/FontSize';
import type { ConfigEditModelMeta } from './ConfigEditPanel';
import {
  CLAUDE_MODEL_ROLES,
  CLAUDE_ROLE_LABELS,
  hasClaudeOneMMarker,
  setClaudeOneMMarker,
  stripClaudeOneMMarker,
} from '../constants/claudeModels';

// info 角色模型字段接口
export interface ClaudeRoleModelFieldsProps {
  // info 配置对象（configBlob，env 段读写）
  config: Record<string, unknown>;
  // info 全量模型列表（过滤后的可选项）
  models: ConfigEditModelMeta[];
  // info 模型过滤函数（限定当前供应商可选模型）
  modelFilter: (model: ConfigEditModelMeta) => boolean;
  // info 变更回调（替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
}

// info 角色行容器
const RoleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
`;

// info 角色标签
const RoleLabel = styled.span`
  width: 96px;
  flex-shrink: 0;
  font-size: ${FontSize.Small};
  color: ${Color.TextColor};
`;

// info 1M 勾选容器
const OneMWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 角色模型下拉（占满剩余宽度，显式 string 泛型保持 onChange 推断）
const RoleSelect = styled(Select<string>)`
  flex: 1;
  min-width: 0;
`;

// info 从模型 id（provider/model）提取 raw 模型名
function rawModelOf(modelId: string): string {
  const dot = modelId.lastIndexOf('/');
  return dot >= 0 ? modelId.slice(dot + 1) : modelId;
}

/** Claude detailed 模式角色模型选择区 */
export function ClaudeRoleModelFields({
  config,
  models,
  modelFilter,
  onChange,
}: ClaudeRoleModelFieldsProps) {
  // info env 段（configBlob.env）
  const env = useMemo(() => {
    const raw = config.env;
    return raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  }, [config.env]);

  // info 过滤后的可选模型选项
  const modelOptions = useMemo(
    () => models.filter(modelFilter).map((model) => ({ label: model.name, value: model.id })),
    [models, modelFilter],
  );

  // info 更新角色模型 env 键（name 键同步写剥离 marker 后的值，清空时删除两键）
  const updateRole = useCallback(
    (role: (typeof CLAUDE_MODEL_ROLES)[number], rawModelId: string) => {
      const nextEnv: Record<string, unknown> = { ...env };
      if (rawModelId) {
        nextEnv[role.model] = rawModelId;
        if ('name' in role && role.name) nextEnv[role.name] = stripClaudeOneMMarker(rawModelId);
      } else {
        delete nextEnv[role.model];
        if ('name' in role && role.name) delete nextEnv[role.name];
      }
      onChange({ ...config, env: nextEnv });
    },
    [env, config, onChange],
  );

  // info 选择模型：写入剥离 1M 的 raw id，并保持当前 1M 状态
  const handleSelectModel = useCallback(
    (role: (typeof CLAUDE_MODEL_ROLES)[number], modelId: string | undefined, uses1M: boolean) => {
      if (!modelId) {
        updateRole(role, '');
        return;
      }
      const raw = rawModelOf(modelId);
      updateRole(role, uses1M ? setClaudeOneMMarker(raw, true) : raw);
    },
    [updateRole],
  );

  // info 切换 1M 状态（基于已选模型 raw id 追加/移除 marker）
  const handleToggleOneM = useCallback(
    (role: (typeof CLAUDE_MODEL_ROLES)[number], enabled: boolean) => {
      const value = env[role.model];
      const raw = typeof value === 'string' ? stripClaudeOneMMarker(value) : '';
      if (raw) updateRole(role, setClaudeOneMMarker(raw, enabled));
    },
    [env, updateRole],
  );

  // info 回显：env raw 值 → 匹配的模型 id
  const resolveSelectedModelId = useCallback(
    (raw: string) => {
      const candidate = stripClaudeOneMMarker(raw);
      if (!candidate) return undefined;
      return models.find((model) => rawModelOf(model.id) === candidate)?.id;
    },
    [models],
  );

  return (
    <>
      {CLAUDE_MODEL_ROLES.map((role) => {
        const envValue = typeof env[role.model] === 'string' ? (env[role.model] as string) : '';
        const uses1M = hasClaudeOneMMarker(envValue);
        const selectedId = resolveSelectedModelId(envValue);
        return (
          <RoleRow key={role.roleKey}>
            <RoleLabel>{CLAUDE_ROLE_LABELS[role.roleKey] ?? role.roleKey}</RoleLabel>
            <RoleSelect
              placeholder="请选择模型"
              allowClear
              showSearch
              optionFilterProp="label"
              value={selectedId}
              onChange={(modelId) => handleSelectModel(role, modelId, uses1M)}
              options={modelOptions}
            />
            {role.supports1M && selectedId && (
              <OneMWrapper>
                <span>1M</span>
                <Checkbox
                  checked={uses1M}
                  onChange={(event) => handleToggleOneM(role, event.target.checked)}
                />
              </OneMWrapper>
            )}
          </RoleRow>
        );
      })}
    </>
  );
}
