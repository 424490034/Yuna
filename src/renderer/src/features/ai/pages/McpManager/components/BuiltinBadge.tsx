// info 内置 server 角标组件
// info 用于在卡片上标识进程内自研 server

import React from 'react';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { FontWeight } from '../../../../../styles/FontWeight';

// info 内置角标容器
const BadgeWrapper = styled.span`
  // info 字号
  font-size: ${FontSize.XSmall};
  // info 字重
  font-weight: ${FontWeight.Medium};
  // info 内边距
  padding: 2px 8px;
  // info 圆角
  border-radius: 10px;
  // info 主题色
  color: ${Color.Primary};
  background: ${Color.PrimaryLight};
  border: 1px solid ${Color.BorderPrimary};
  flex-shrink: 0;
`;

// info 内置角标
export const BuiltinBadge: React.FC = () => {
  // info 展示「内置」标识
  return <BadgeWrapper>内置</BadgeWrapper>;
};

