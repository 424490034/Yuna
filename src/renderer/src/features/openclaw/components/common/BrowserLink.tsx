/**
 * BrowserLink 组件
 * Markdown 链接渲染组件，包装链接子元素并提供换行样式
 */
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import styled from 'styled-components';

/** BrowserLink 属性 */
export interface BrowserLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
}

/* 链接包装容器，提供断词换行 */
const LinkContainer = styled.span`
  overflow-wrap: anywhere;
  word-break: break-all;
`;

/** 浏览器链接组件 */
export function BrowserLink({
  children,
}: BrowserLinkProps): ReactNode {
  return (
    <LinkContainer>
      {children}
    </LinkContainer>
  );
}

export default BrowserLink;

