// info QuickActions — 快捷指令欢迎屏组件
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
  // info 点击指令时回填 prompt 文本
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
  // info 无障碍标识前缀 — 保证多实例下 aria-labelledby 唯一
  const idPrefix = useId();

  // info 是否存在可渲染的指令（分组为空或全部子项为空时不渲染容器）
  const hasItems = useMemo(
    () => groups.some((group) => group.items.length > 0),
    [groups],
  );

  // info 点击指令 — 将对应 prompt 交给外部回填
  const handleSelect = useCallback(
    (item: QuickActionItem) => {
      onSelect(item.prompt);
    },
    [onSelect],
  );

  // info 无任何指令时不渲染容器
  if (!hasItems) {
    return null;
  }

  return (
    <QuickActionsRoot className={className}>
      {groups.map((group, groupIndex) => {
        // info 分组标题 id，用于 group 语义关联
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
