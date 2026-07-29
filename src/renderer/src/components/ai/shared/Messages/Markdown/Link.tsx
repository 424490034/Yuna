// info Link — 可点击链接组件，蓝色外观，新窗口打开
import React, { type JSX } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';

// info 组件 Props
export interface LinkProps {
  // info 链接地址
  href: string;
  // info 子元素（链接文本）
  children: React.ReactNode;
}

// info 蓝色链接样式
const StyledLink = styled.a`
  font-size: ${FontSize.Medium};
  color: var(--primary);
  text-decoration: none;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }

  &:visited {
    color: var(--primary);
  }
`;

// info Link 组件 — 渲染可点击的外部链接
export function Link(props: LinkProps): JSX.Element {
  const { href, children } = props;

  return (
    <StyledLink href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </StyledLink>
  );
}