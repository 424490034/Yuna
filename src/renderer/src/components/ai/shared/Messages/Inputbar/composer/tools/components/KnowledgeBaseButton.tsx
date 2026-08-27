// info 知识库按钮 — 注册知识库选择启动器，点击后打开知识库选择面板

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSearchOutlined } from '@ant-design/icons';
import { Checkbox } from 'antd';
import styled from 'styled-components';
import { Modal } from '../../../../../../../../components/Modal';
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
// info 渲染弹窗本体，通过 useEffect 注册启动器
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

  // info 可用知识库列表（优先使用可选范围，否则退回当前选中项）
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
    <KnowledgeBasePickerModal
      visible={pickerVisible}
      availableBases={availableBases}
      selectedBases={selectedBases ?? EMPTY_KNOWLEDGE_BASES}
      onSelect={onSelect}
      onClose={() => setPickerVisible(false)}
    />
  );
};

// info 稳定的空数组常量（避免每次渲染产生新引用导致下游状态被重置）
const EMPTY_KNOWLEDGE_BASES: KnowledgeBase[] = [];

// info 知识库选择 Modal Props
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

// info 知识库选择弹窗（基于项目统一 Modal 封装，挂载到窗口容器内并自适应高度）
const KnowledgeBasePickerModal: React.FC<KnowledgeBasePickerModalProps> = ({
  visible,
  availableBases,
  selectedBases,
  onSelect,
  onClose,
}) => {
  // info 主题类名（弹层挂载到 body 时携带，保证 CSS 变量可解析）
  const { themeClassName } = useAiSharedThemeContext();

  // info 当前已选中知识库 ID 集合
  const selectedIds = useMemo(
    () => new Set(selectedBases.map((base) => base.id)),
    [selectedBases],
  );

  // info 临时选中状态（确认前暂存，避免直接写入全局）
  const [tempSelectedIds, setTempSelectedIds] =
    useState<Set<string>>(selectedIds);

  // info 记录上一次可见性（仅在「关闭 -> 打开」跳变时重置临时状态）
  const prevVisibleRef = useRef(visible);

  // info 打开瞬间同步临时选中集合，弹窗期间不被外部渲染干扰
  useEffect(() => {
    if (visible && !prevVisibleRef.current) {
      setTempSelectedIds(new Set(selectedBases.map((base) => base.id)));
    }
    prevVisibleRef.current = visible;
  }, [visible, selectedBases]);

  // info 切换某一项的选中态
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

  // info 确认选择并写回外部状态
  const handleConfirm = useCallback(() => {
    const nextBases = availableBases.filter((base) =>
      tempSelectedIds.has(base.id),
    );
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
        <EmptyText>暂无可用知识库</EmptyText>
      ) : (
        <BaseListWrapper>
          {availableBases.map((base) => (
            <BaseItemRow key={base.id} onClick={() => handleToggle(base.id)}>
              <CheckboxSlot>
                <Checkbox checked={tempSelectedIds.has(base.id)} />
              </CheckboxSlot>
              <FileSearchOutlined />
              <span>{base.name}</span>
            </BaseItemRow>
          ))}
        </BaseListWrapper>
      )}
    </Modal>
  );
};

// info 空态提示文案
const EmptyText = styled.div`
  width: 100%;

  color: var(--text-tertiary, #999);
  text-align: center;
  padding: 24px 0;
`;

// info 知识库列表滚动容器
const BaseListWrapper = styled.div`
  width: 100%;
  max-height: 300px;
  overflow-y: auto;
`;

// info 知识库条目行
const BaseItemRow = styled.div`
  display: flex;
  gap: 8px;
  align-items: center;

  margin-bottom: 4px;
  padding: 8px 12px;
  border-radius: 6px;

  cursor: pointer;

  color: var(--text-primary, #1a1a1a);
  transition: background-color 0.2s ease;

  &:hover {
    background-color: var(--hover-bg, rgba(0, 0, 0, 0.06));
  }
`;

// info 复选框挂载点（屏蔽自身事件，统一交给行处理点击）
const CheckboxSlot = styled.span`
  display: inline-flex;
  pointer-events: none;
`;
