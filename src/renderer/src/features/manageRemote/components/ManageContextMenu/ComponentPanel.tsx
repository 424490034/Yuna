import { MacMenuItem } from '../../consts/contextMenu';
import { ComponentPanelWrap } from './styles';
import { MacMenuItemRect } from './types';

// info 组件面板参数
export type ComponentPanelProps = {
  // info 菜单项数据
  item: MacMenuItem | null;
  // info 锚点矩形信息
  anchorRect: MacMenuItemRect | null;
  // info 面板宽度
  width: number;
};

// info 组件型菜单面板（简化版：浏览器环境无 NavMenu 注册表，始终返回 null）
export const ComponentPanel = ({
  item,
  anchorRect,
  width,
}: ComponentPanelProps) => {
  // info 无组件注册表时不渲染任何内容
  if (!item || !anchorRect) return null;

  // info 保留面板定位计算逻辑，便于后续扩展
  const panelWidth = Math.max(width, 200);
  const canOpenRight = anchorRect.right + panelWidth + 8 < window.innerWidth;
  const left = canOpenRight ? anchorRect.right + 8 : undefined;
  const right = canOpenRight
    ? undefined
    : Math.max(8, window.innerWidth - anchorRect.left + 8);

  // info 浏览器环境无注册组件，面板不渲染
  return (
    <ComponentPanelWrap
      className="compPanel"
      $left={left}
      $right={right}
      $top={Math.max(8, anchorRect.top)}
      $width={panelWidth}
    />
  );
};
