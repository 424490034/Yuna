import React from 'react';
import styled from 'styled-components';

// info Icon组件属性接口
interface ManageIconProps {
  // info CSS类名
  className?: string;
  // info 图标源（图标名称或完整URL）
  src?: string;
  // info 图标宽度
  width?: number;
  // info 是否为外部图标（完整URL或base64）
  ext?: boolean;
  // info 菜单标识
  menu?: string;
  // info 点击回调
  onClick?: React.MouseEventHandler<HTMLElement>;
}

// info 图标容器样式
const IconContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: inherit;
`;

/**
 * manageRemote 专用图标组件
 * 移除 Redux 依赖，仅渲染图片图标
 * 支持内部图标（img/icon/ 前缀）和外部图标（完整URL/base64）
 */
export const ManageIcon: React.FC<ManageIconProps> = ({
  className = '',
  src,
  width,
  ext,
  menu,
  onClick,
}) => {
  // info 计算图标源路径
  let iconSrc: string | undefined;

  if (!src) {
    iconSrc = undefined;
  } else if (ext || src.includes('http') || src.startsWith('data:')) {
    // info 外部图标：完整URL或base64
    iconSrc = src;
  } else {
    // info 内部图标：拼接 img/icon/ 前缀
    iconSrc = `img/icon/${src}.png`;
  }

  if (!iconSrc) {
    return <div className={`uicon ${className}`} />;
  }

  return (
    <IconContainer
      className={`uicon ${className}`}
      onClick={onClick}
      data-menu={menu}
    >
      <img
        src={iconSrc}
        alt=""
        style={{
          width: width ? `${width}px` : undefined,
          height: width ? `${width}px` : undefined,
          objectFit: 'contain',
          pointerEvents: 'none',
          userSelect: 'none',
        }}
        draggable={false}
      />
    </IconContainer>
  );
};
