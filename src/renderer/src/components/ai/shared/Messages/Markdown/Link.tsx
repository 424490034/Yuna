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

// info 安全协议白名单 — 仅允许 http/https/mailto，过滤 javascript:/data: 等危险协议
const SAFE_PROTOCOLS = /^(https?:|mailto:|\/|#|\.)/;

// info Link 组件 — 渲染可点击的外部链接（过滤危险协议防止 XSS）
export function Link(props: LinkProps): JSX.Element {
  const { href, children } = props;

  // info 非安全协议的链接降级为纯文本显示（不可点击）
  if (!SAFE_PROTOCOLS.test(href)) {
    return <span>{children}</span>;
  }

  return (
    <StyledLink href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </StyledLink>
  );
}