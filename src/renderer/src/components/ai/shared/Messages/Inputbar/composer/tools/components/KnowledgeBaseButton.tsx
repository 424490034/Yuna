// info 知识库按钮 — 注册知识库选择启动器，点击后打开知识库选择面板
// info 基于 Cherry Studio KnowledgeBaseButton 设计迁移，适配 yuan-platform 技术栈

import React, { useCallback, useEffect, useMemo } from 'react';
import { FileSearchOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { KNOWLEDGE_BASE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
import type { ToolLauncherApi } from '../../toolRuntime/types';
import type { KnowledgeBase } from '../../toolRuntime/ComposerToolRuntimeProvider';

// info 知识库按钮 Props
interface KnowledgeBaseButtonProps {
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 已配置的知识库 ID 列表
  configuredKnowledgeBaseIds?: readonly string[];
  // info 当前选中的知识库列表
  selectedBases?: KnowledgeBase[];
  // info 知识库选择回调
  onSelect: (bases: KnowledgeBase[]) => void;
  // info 是否禁用
  disabled?: boolean;
  // info 禁用原因
  disabledReason?: string;
}

// info 知识库选择面板 Props
interface KnowledgeBasePickerProps {
  // info 可选的知识库列表
  availableBases: KnowledgeBase[];
  // info 当前选中的知识库 ID 集合
  selectedIds: Set<string>;
  // info 选择回调
  onSelect: (bases: KnowledgeBase[]) => void;
  // info 关闭回调
  onClose: () => void;
}

// info 知识库选择面板组件（TODO: 后续实现完整的 Modal 选择器 UI）
// info eslint-disable-next-line @typescript-eslint/no-unused-vars
const _KnowledgeBasePicker: React.FC<KnowledgeBasePickerProps> = ({
  availableBases,
  selectedIds,
  onSelect,
  onClose,
}) => {
  // info 切换知识库选中状态
  const handleToggle = useCallback(
    (base: KnowledgeBase) => {
      const nextIds = new Set(selectedIds);
      if (nextIds.has(base.id)) {
        nextIds.delete(base.id);
      } else {
        nextIds.add(base.id);
      }
      const nextBases = availableBases.filter((b) => nextIds.has(b.id));
      onSelect(nextBases);
    },
    [availableBases, onSelect, selectedIds],
  );

  // info 确认选择
  const handleConfirm = useCallback(() => {
    onClose();
  }, [onClose]);

  return (
    <div>
      {/* TODO: 实现完整的知识库选择器 Modal UI，包含搜索、多选、确认/取消操作 */}
      <div
        style={{
          padding: '12px',
          minWidth: '200px',
          maxHeight: '300px',
          overflowY: 'auto',
        }}
      >
        {availableBases.length === 0 ? (
          <div style={{ color: '#999', textAlign: 'center' }}>
            {/* TODO: i18n 翻译 */}
            暂无可用知识库
          </div>
        ) : (
          availableBases.map((base) => (
            <div
              key={base.id}
              onClick={() => handleToggle(base)}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                backgroundColor: selectedIds.has(base.id) ? 'rgba(44, 104, 255, 0.1)' : 'transparent',
                borderRadius: '6px',
                marginBottom: '4px',
              }}
            >
              <FileSearchOutlined
                style={{
                  color: selectedIds.has(base.id) ? '#2c68ff' : '#999',
                }}
              />
              <span>{base.name}</span>
            </div>
          ))
        )}
      </div>
      {/* TODO: 添加确认/取消按钮 */}
      <div style={{ padding: '8px 12px', borderTop: '1px solid #eee', textAlign: 'right' }}>
        <button onClick={handleConfirm} style={{ cursor: 'pointer' }}>
          {/* TODO: i18n 翻译 */}
          确定
        </button>
      </div>
    </div>
  );
};

// info 知识库工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const KnowledgeBaseToolRuntime: React.FC<KnowledgeBaseButtonProps> = (props) => {
  const {
    launcher,
    configuredKnowledgeBaseIds,
    selectedBases,
    onSelect: _onSelect,
    disabled,
    disabledReason,
  } = props;
  const { t } = useTranslation();

  // info 是否已启用知识库
  const isEnabled = (selectedBases?.length ?? 0) > 0;

  // info TODO: 从全局状态获取可用知识库列表
  // info 当前使用空列表，后续与 useKnowledgeBases hook 集成
  const availableBases = useMemo<KnowledgeBase[]>(() => {
    // info 过滤已配置的知识库
    const configuredIds = new Set(configuredKnowledgeBaseIds ?? []);
    if (configuredIds.size === 0) {
      // info 未配置时返回空列表，后续从后端获取全部知识库
      return [];
    }
    return (selectedBases ?? []).filter((base) => configuredIds.has(base.id));
  }, [configuredKnowledgeBaseIds, selectedBases]);

  // info 是否禁用
  const isDisabled = disabled || availableBases.length === 0;

  // info 禁用原因
  const resolvedDisabledReason = isDisabled
    ? disabledReason ?? (disabled
      ? t('chat.input.knowledge_base_disabled_by_files')
      : t('chat.save.knowledge.empty.no_knowledge_base'))
    : undefined;

  // info 打开知识库选择面板
  const openKnowledgeBasePanel = useCallback(() => {
    if (isDisabled) return;

    // info TODO: 使用 Modal 或 Dropdown 打开知识库选择器
    // info 当前为占位实现，后续集成 QuickPanel 或 Modal
    const selectedIds = new Set((selectedBases ?? []).map((base) => base.id));
    // info 创建临时容器用于渲染选择器
    const container = document.createElement('div');
    container.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000;background:#fff;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,0.12);';
    container.id = 'kb-picker-temp';
    document.body.appendChild(container);

    // info TODO: 替换为 React Portal 渲染的 Modal
    // info 当前使用简易 DOM 操作作为占位，后续使用 antd Modal + createRoot/Portal
    const _handleClose = () => {
      const el = document.getElementById('kb-picker-temp');
      if (el) {
        el.remove();
      }
    };

    // info 渲染选择器内容
    const availableBasesForPicker = (selectedBases ?? []).filter((base) => {
      const configuredIds = new Set(configuredKnowledgeBaseIds ?? []);
      if (configuredIds.size === 0) return true;
      return configuredIds.has(base.id);
    });

    const renderContent = () => {
      if (availableBasesForPicker.length === 0) {
        return '<div style="padding:12px;color:#999;text-align:center;">暂无可用知识库</div>';
      }
      return availableBasesForPicker
        .map(
          (base) =>
            `<div style="padding:8px 12px;cursor:pointer;display:flex;align-items:center;gap:8px;border-radius:6px;margin-bottom:4px;${selectedIds.has(base.id) ? 'background:rgba(44,104,255,0.1);' : ''}"><span>${base.name}</span></div>`,
        )
        .join('');
    };

    container.innerHTML = `
      <div style="padding:12px;min-width:200px;max-height:300px;overflow-y:auto;">
        ${renderContent()}
      </div>
      <div style="padding:8px 12px;border-top:1px solid #eee;text-align:right;">
        <button style="cursor:pointer;padding:4px 16px;background:#2c68ff;color:#fff;border:none;border-radius:4px;" onclick="document.getElementById('kb-picker-temp')?.remove()">确定</button>
      </div>
    `;
  }, [isDisabled, selectedBases, configuredKnowledgeBaseIds]);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...KNOWLEDGE_BASE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: t('chat.input.knowledge_base'),
        description: resolvedDisabledReason ?? '',
        disabledReason: resolvedDisabledReason,
        active: isEnabled,
        showInActiveControls: false,
        disabled: isDisabled,
        action: openKnowledgeBasePanel,
      },
    ]);

    return () => {
      disposeLauncher();
    };
  }, [isDisabled, isEnabled, launcher, openKnowledgeBasePanel, resolvedDisabledReason, t]);

  return null;
};