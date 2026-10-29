// info QuickActions — 现代 AI 欢迎屏（品牌头 + 快捷指令卡片组）
// info 纯展示 + 回填：点击指令仅通过 onSelect 传出 prompt，不直接发起请求
import React, { useCallback, useId, useMemo } from 'react';
import { DEFAULT_QUICK_ACTION_GROUPS } from './groups';
import type { QuickActionGroup, QuickActionItem } from './groups';
import {
  ActionButton,
  GroupSection,
  GroupTitle,
  ItemsRow,
  QuickActionsRoot,
  WelcomeBrand,
  WelcomeGreeting,
  WelcomeHeader,
  WelcomeSubtitle,
} from './styles';

// info 对外再导出类型与默认数据，便于业务侧直接引用
export type {
  QuickActionGroup,
  QuickActionItem,
} from './groups';
export { DEFAULT_QUICK_ACTION_GROUPS } from './groups';

// info QuickActions 组件 Props
export interface QuickActionsProps {
  // info 快捷指令分组（缺省使用默认分组）
  groups?: QuickActionGroup[];
  // info 点击快捷指令时回传 prompt 文本
  onSelect: (prompt: string) => void;
  // info 自定义类名
  className?: string;
}

// info 快捷指令欢迎屏
export const QuickActions: React.FC<QuickActionsProps> = ({
  groups = DEFAULT_QUICK_ACTION_GROUPS,
  onSelect,
  className,
}) => {
  // info 组合键标识前缀， 保证实例间 aria-labelledby 唯一
  const idPrefix = useId();

  // info 是否存在可渲染指令（全部为空或全空数组时整屏不渲染）
  const hasItems = useMemo(
    () => groups.some((group) => group.items.length > 0),
    [groups],
  );

  // info 点击快捷指令 → 透传对应 prompt 给外部回调
  const handleSelect = useCallback(
    (item: QuickActionItem) => {
      onSelect(item.prompt);
    },
    [onSelect],
  );

  // info 无任何指令时不渲染本屏
  if (!hasItems) {
    return null;
  }

  return (
    <QuickActionsRoot className={className}>
      {/* info 品牌头：徽标 + 欢迎语 + 使用说明，居中构成欢迎页视觉锚点 */}
      <WelcomeHeader>
        <WelcomeBrand aria-hidden>✦</WelcomeBrand>
        <WelcomeGreeting>有什么可以帮忙？</WelcomeGreeting>
        <WelcomeSubtitle>试试下面的快捷指令，或直接输入你的问题开始对话</WelcomeSubtitle>
      </WelcomeHeader>
      {groups.map((group, groupIndex) => {
        // info 分组标题 id，供分组 aria-labelledby 引用
        const titleId = `${idPrefix}-quick-action-title-${groupIndex}`;

        return (
          <GroupSection key={group.key} role="group" aria-labelledby={titleId}>
            <GroupTitle id={titleId}>{group.title}</GroupTitle>
            <ItemsRow>
              {group.items.map((item) => (
                <ActionButton
                  key={item.key}
                  type="button"
                  onClick={() => handleSelect(item)}
                >
                  {item.label}
                </ActionButton>
              ))}
            </ItemsRow>
          </GroupSection>
        );
      })}
    </QuickActionsRoot>
  );
};
