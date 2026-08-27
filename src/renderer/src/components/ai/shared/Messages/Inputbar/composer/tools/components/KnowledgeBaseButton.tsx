// info 知识库按钮 — 注册知识库选择启动器，点击后打开知识库选择面板
// info 参考 KnowledgeBaseButton 适配

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSearchOutlined } from '@ant-design/icons';
import { Modal, Checkbox } from 'antd';
import { KNOWLEDGE_BASE_TOOLBAR_MANIFEST } from '../../toolRuntime/toolbarManifests';
// info 局部主题上下文（获取主题类名，供弹层 Portal 携带以解析 CSS 变量）
import { useAiSharedThemeContext } from '../../../../../providers/AiSharedThemeProvider';
import type { ToolLauncherApi } from '../../toolRuntime/types';
import type { KnowledgeBase } from '../../toolRuntime/ComposerToolRuntimeProvider';

// info 知识库按钮 Props
interface KnowledgeBaseButtonProps {
  // info 启动器 API
  launcher: ToolLauncherApi;
  // info 当前选中的知识库列表
  selectedBases?: KnowledgeBase[];
  // info 知识库选择回调
  onSelect: (bases: KnowledgeBase[]) => void;
  // info 可选的知识库列表
  selectableKnowledgeBases?: KnowledgeBase[];
  // info 是否禁用
  disabled?: boolean;
  // info 禁用原因
  disabledReason?: string;
}

// info 知识库工具运行时组件（Headless）
// info 渲染 null，仅通过 useEffect 注册启动器
export const KnowledgeBaseToolRuntime: React.FC<KnowledgeBaseButtonProps> = (
  props,
) => {
  const {
    launcher,
    selectedBases,
    onSelect,
    selectableKnowledgeBases,
    disabled,
    disabledReason,
  } = props;

  // info 知识库选择弹窗可见性
  const [pickerVisible, setPickerVisible] = useState(false);

  // info 是否已启用知识库
  const isEnabled = (selectedBases?.length ?? 0) > 0;

  // info 可用知识库列表（优先使用 selectableKnowledgeBases，否则使用 selectedBases）
  const availableBases = useMemo<KnowledgeBase[]>(() => {
    if (selectableKnowledgeBases && selectableKnowledgeBases.length > 0) {
      return selectableKnowledgeBases;
    }
    return selectedBases ?? [];
  }, [selectableKnowledgeBases, selectedBases]);

  // info 是否禁用
  const isDisabled = disabled || availableBases.length === 0;

  // info 禁用原因
  const resolvedDisabledReason = isDisabled
    ? (disabledReason ??
      (disabled ? '移除附件后可使用知识库' : '暂无可用知识库，请先创建知识库'))
    : undefined;

  // info 打开知识库选择面板
  const openKnowledgeBasePanel = useCallback(() => {
    if (isDisabled) return;
    setPickerVisible(true);
  }, [isDisabled]);

  // info 注册启动器
  useEffect(() => {
    const disposeLauncher = launcher.registerLaunchers([
      {
        ...KNOWLEDGE_BASE_TOOLBAR_MANIFEST.toolbar,
        sources: ['popover'] as const,
        label: '知识库',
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
  }, [
    isDisabled,
    isEnabled,
    launcher,
    openKnowledgeBasePanel,
    resolvedDisabledReason,
  ]);

  return (
    <>
      <KnowledgeBasePickerModal
        visible={pickerVisible}
        availableBases={availableBases}
        selectedBases={selectedBases ?? []}
        onSelect={onSelect}
        onClose={() => setPickerVisible(false)}
      />
    </>
  );
};

// info 知识库选择 Modal
interface KnowledgeBasePickerModalProps {
  // info 是否可见
  visible: boolean;
  // info 可选的知识库列表
  availableBases: KnowledgeBase[];
  // info 当前选中的知识库列表
  selectedBases: KnowledgeBase[];
  // info 选择回调
  onSelect: (bases: KnowledgeBase[]) => void;
  // info 关闭回调
  onClose: () => void;
}

const KnowledgeBasePickerModal: React.FC<KnowledgeBasePickerModalProps> = ({
  visible,
  availableBases,
  selectedBases,
  onSelect,
  onClose,
}) => {
  // info 主题类名（弹层挂载到 body 时携带，保证 CSS 变量可解析）
  const { themeClassName } = useAiSharedThemeContext();

  const selectedIds = useMemo(
    () => new Set(selectedBases.map((b) => b.id)),
    [selectedBases],
  );

  // info 临时选中状态（确认前暂存）
  const [tempSelectedIds, setTempSelectedIds] =
    useState<Set<string>>(selectedIds);

  // info 打开时同步临时状态
  useEffect(() => {
    if (visible) {
      setTempSelectedIds(new Set(selectedBases.map((b) => b.id)));
    }
  }, [visible, selectedBases]);

  // info 切换选中
  const handleToggle = useCallback((id: string) => {
    setTempSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // info 确认选择
  const handleConfirm = useCallback(() => {
    const nextBases = availableBases.filter((b) => tempSelectedIds.has(b.id));
    onSelect(nextBases);
    onClose();
  }, [availableBases, onClose, onSelect, tempSelectedIds]);

  return (
    <Modal
      title="选择知识库"
      open={visible}
      onOk={handleConfirm}
      onCancel={onClose}
      okText="确定"
      cancelText="取消"
      width={400}
      rootClassName={themeClassName}
    >
      {availableBases.length === 0 ? (
        <div style={{ color: 'var(--text-tertiary)', textAlign: 'center', padding: '24px 0' }}>
          暂无可用知识库
        </div>
      ) : (
        <div style={{ maxHeight: 300, overflowY: 'auto' }}>
          {availableBases.map((base) => (
            <div
              key={base.id}
              onClick={() => handleToggle(base.id)}
              style={{
                padding: '8px 12px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                borderRadius: '6px',
                marginBottom: '4px',
              }}
            >
              <Checkbox checked={tempSelectedIds.has(base.id)} />
              <FileSearchOutlined />
              <span>{base.name}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
