// info SiblingNavigator 组件 - 消息分支树导航器（< 1/N > 格式）
// info 显示当前消息在兄弟组中的位置，支持左右切换和新建分支
import React, { useCallback, useMemo } from 'react';
// 左右箭头图标 + 新建分支图标
import { LeftOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
// Siblings Context hook
import { useSiblings } from '../../../context/SiblingsContext';
// 消息类型
import type { YuanUIMessage } from '../../../types/message';
// 组件 Props 类型
import type { SiblingNavigatorProps } from './SiblingNavigator.types';
// 样式组件
import { NavigatorContainer, NavButton, NewBranchButton, PositionLabel } from './SiblingNavigator.styles';

// info SiblingNavigator 组件 - 兄弟消息分支导航
export const SiblingNavigator: React.FC<SiblingNavigatorProps> = ({
  message,
  onNewBranch,
}) => {
  // info 从 Context 获取兄弟消息映射和切换方法
  const { siblingsMap, setActiveMessageId } = useSiblings();

  // info 获取当前消息的兄弟组 ID
  const siblingsGroupId = message.metadata.siblingsGroupId;

  // info 获取兄弟消息列表 - 从 siblingsMap 中按 groupId 查找
  const siblings = useMemo<YuanUIMessage[]>(() => {
    if (siblingsGroupId === undefined || siblingsGroupId === null) {
      return [];
    }
    return siblingsMap[String(siblingsGroupId)] ?? [];
  }, [siblingsMap, siblingsGroupId]);

  // info 计算当前消息在兄弟列表中的索引
  const currentIndex = useMemo(() => {
    return siblings.findIndex((s) => s.id === message.id);
  }, [siblings, message.id]);

  // info 位置（从 1 开始）和总数
  const total = siblings.length;
  const position = currentIndex + 1;

  // info 是否为第一条（左箭头禁用）
  const isFirst = currentIndex === 0;
  // info 是否为最后一条（右箭头禁用）
  const isLast = currentIndex === total - 1;

  // info 点击左箭头 - 切换到上一个兄弟消息
  const handlePrev = useCallback(() => {
    // info 安全检查：防止索引越界
    if (isFirst || currentIndex <= 0) return;
    setActiveMessageId(siblings[currentIndex - 1].id);
  }, [isFirst, currentIndex, setActiveMessageId, siblings]);

  // info 点击右箭头 - 切换到下一个兄弟消息
  const handleNext = useCallback(() => {
    // info 安全检查：防止索引越界
    if (isLast || currentIndex < 0 || currentIndex >= total - 1) return;
    setActiveMessageId(siblings[currentIndex + 1].id);
  }, [isLast, currentIndex, total, setActiveMessageId, siblings]);

  // info 点击新建分支按钮
  const handleNewBranch = useCallback(() => {
    onNewBranch?.(message);
  }, [onNewBranch, message]);

  // info 无兄弟消息或只有自身时，不渲染导航器（必须在所有 Hook 之后）
  if (siblings.length <= 1 || currentIndex === -1) {
    return null;
  }

  return (
    <NavigatorContainer role="navigation" aria-label="兄弟消息导航">
      {/* info 左箭头 - 切换到上一个兄弟 */}
      <NavButton
        disabled={isFirst}
        onClick={handlePrev}
        aria-label="上一个兄弟消息"
        type="button"
      >
        <LeftOutlined />
      </NavButton>

      {/* info 位置标签 - 当前/总数 */}
      <PositionLabel>
        {position}/{total}
      </PositionLabel>

      {/* info 右箭头 - 切换到下一个兄弟 */}
      <NavButton
        disabled={isLast}
        onClick={handleNext}
        aria-label="下一个兄弟消息"
        type="button"
      >
        <RightOutlined />
      </NavButton>

      {/* info 新建分支按钮 */}
      <NewBranchButton
        onClick={handleNewBranch}
        aria-label="新建分支"
        type="button"
      >
        <PlusOutlined />
      </NewBranchButton>
    </NavigatorContainer>
  );
};
