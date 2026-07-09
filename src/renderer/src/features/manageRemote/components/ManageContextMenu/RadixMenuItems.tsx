import * as ContextMenu from '@radix-ui/react-context-menu';
import { CaretRightOutlined } from '@ant-design/icons';
import { MacMenuItem } from '../../consts/contextMenu';
import {
  CheckMark,
  MenuCheckboxItem,
  MenuItem,
  MenuItemContent,
  MenuItemIndicator,
  MenuLabel,
  MenuSeparator,
  MenuSubContent,
  MenuSubTrigger,
  SubMenuArrow,
} from './styles';
import { MacMenuClickHandler } from './types';

// info 菜单列表渲染参数
export type RadixMenuItemsProps = {
  // info 菜单项列表
  items: MacMenuItem[];
  // info 菜单宽度
  width: number;
  // info 菜单层级
  level?: number;
  // info 点击处理函数
  onClick: MacMenuClickHandler;
};

// info 生成菜单项稳定键
const getMacMenuItemKey = (
  item: MacMenuItem,
  index: number,
  prefix: string,
): string => {
  if (item.key) return `${prefix}-${item.key}`;
  if (item.action) return `${prefix}-${item.action}-${item.payload ?? index}`;

  return `${prefix}-${item.label || 'divider'}-${index}`;
};

// info 渲染菜单项内容
const renderMenuItemContent = (item: MacMenuItem) => {
  return (
    <MenuItemContent>
      <CheckMark>{item.checked ? '✓' : ''}</CheckMark>
      <MenuLabel>{item.label}</MenuLabel>
    </MenuItemContent>
  );
};

// info 生成菜单选择处理函数
const createSelectHandler = (params: {
  item: MacMenuItem;
  onClick: MacMenuClickHandler;
}) => {
  return (event: Event) => {
    event.preventDefault();
    params.onClick(
      params.item,
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget
        : undefined,
    );
  };
};

// info Radix 菜单列表
export const RadixMenuItems = ({
  items,
  width,
  level = 0,
  onClick,
}: RadixMenuItemsProps) => {
  return (
    <>
      {items.map((item, index) => {
        const key = getMacMenuItemKey(item, index, `level-${level}`);

        // info 分割线
        if (item.type === 'hr') {
          return <MenuSeparator key={key} />;
        }

        // info 子菜单
        if (item.children?.length) {
          return (
            <ContextMenu.Sub key={key}>
              <MenuSubTrigger disabled={item.disabled} data-macos-context-menu>
                {renderMenuItemContent(item)}
                <SubMenuArrow>
                  <CaretRightOutlined />
                </SubMenuArrow>
              </MenuSubTrigger>
              <ContextMenu.Portal>
                <MenuSubContent
                  $width={width}
                  $maxHeight={item.maxHeight}
                  sideOffset={4}
                  alignOffset={-4}
                  data-macos-context-menu
                >
                  <RadixMenuItems
                    items={item.children}
                    width={width}
                    level={level + 1}
                    onClick={onClick}
                  />
                </MenuSubContent>
              </ContextMenu.Portal>
            </ContextMenu.Sub>
          );
        }

        // info 带选中状态的菜单项
        if (item.checked) {
          return (
            <MenuCheckboxItem
              key={key}
              checked={item.checked}
              disabled={item.disabled}
              onSelect={createSelectHandler({ item, onClick })}
              data-macos-context-menu
            >
              <MenuItemIndicator>✓</MenuItemIndicator>
              <MenuLabel>{item.label}</MenuLabel>
            </MenuCheckboxItem>
          );
        }

        // info 普通菜单项
        return (
          <MenuItem
            key={key}
            disabled={item.disabled}
            onSelect={createSelectHandler({ item, onClick })}
            data-macos-context-menu
          >
            {renderMenuItemContent(item)}
          </MenuItem>
        );
      })}
    </>
  );
};
