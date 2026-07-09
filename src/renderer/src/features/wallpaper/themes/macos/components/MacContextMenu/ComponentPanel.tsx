import { MacMenuItem } from '../../providers';
import { getNavMenuComponent } from '../MenuBar/NavMenu/Registry';
import { ComponentPanelWrap } from './styles';
import { MacMenuItemRect } from './types';

// info 组件面板参数
export type ComponentPanelProps = {
  item: MacMenuItem | null;
  anchorRect: MacMenuItemRect | null;
  width: number;
};

// info 组件型菜单面板
export const ComponentPanel = ({ item, anchorRect, width }: ComponentPanelProps) => {
  if (!item || !anchorRect) return null;

  const Component = getNavMenuComponent(item.key);

  if (!Component) return null;

  const panelWidth = Math.max(width, 200);
  const canOpenRight = anchorRect.right + panelWidth + 8 < window.innerWidth;
  const left = canOpenRight ? anchorRect.right + 8 : undefined;
  const right = canOpenRight ? undefined : Math.max(8, window.innerWidth - anchorRect.left + 8);

  return (
    <ComponentPanelWrap
      className="compPanel"
      $left={left}
      $right={right}
      $top={Math.max(8, anchorRect.top)}
      $width={panelWidth}
    >
      <Component item={item} />
    </ComponentPanelWrap>
  );
};
