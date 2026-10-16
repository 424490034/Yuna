/**
 * 文件共享浏览器 — 面包屑导航组件
 * 使用 antd Breadcrumb 展示当前路径层级
 * 添加卡片容器和 HomeFilled 根目录图标，支持深色/浅色主题
 */
import React, { useCallback, useMemo } from 'react';
import { Breadcrumb } from 'antd';
import { HomeFilled } from '@ant-design/icons';
import type { BreadcrumbItemType } from 'antd/es/breadcrumb/Breadcrumb';
import styled, { css } from 'styled-components';
import { BreadcrumbItem } from '../types';

type BreadcrumbNavProps = {
  /** 面包屑数据 */
  items: BreadcrumbItem[];
  /** 点击面包屑项的导航回调 */
  onNavigate: (href: string) => void;
  /** 是否为深色模式 */
  isDark: boolean;
  /** 是否为移动端窄屏 */
  isMobile: boolean;
};

export const BreadcrumbNav: React.FC<BreadcrumbNavProps> = ({
  items,
  onNavigate,
  isDark,
  isMobile,
}) => {
  /** 点击面包屑项 */
  const handleClick = useCallback(
    (href: string) => (e: React.MouseEvent) => {
      e.preventDefault();
      onNavigate(href);
    },
    [onNavigate],
  );

  /** 构建 antd Breadcrumb items，首个为根目录 HomeFilled 图标 */
  const breadcrumbItems = useMemo<BreadcrumbItemType[]>(() => {
    const result: BreadcrumbItemType[] = [];

    // 如果有面包屑数据，第一个项作为根目录，使用 HomeFilled 图标
    if (items.length > 0) {
      result.push({
        title: (
          <a href={items[0].href} onClick={handleClick(items[0].href)}>
            <HomeFilled style={{ fontSize: 14 }} />
          </a>
        ),
        key: items[0].href,
      });
    }

    // 其余面包屑项：最后一项不可点击（当前目录）
    for (let i = 1; i < items.length; i++) {
      const item = items[i];
      const isLast = i === items.length - 1;

      result.push({
        title: isLast ? (
          <span>{item.name}</span>
        ) : (
          <a href={item.href} onClick={handleClick(item.href)}>
            {item.name}
          </a>
        ),
        key: item.href,
      });
    }

    return result;
  }, [items, handleClick]);

  if (items.length === 0) return null;

  return (
    <BreadcrumbCard isDark={isDark} $isMobile={isMobile}>
      <StyledBreadcrumb
        items={breadcrumbItems}
        isDark={isDark}
        $isMobile={isMobile}
      />
    </BreadcrumbCard>
  );
};

/** 面包屑外层卡片容器 */
const BreadcrumbCard = styled.div<{ isDark: boolean; $isMobile: boolean }>`
  margin: 8px 0 16px;
  padding: ${({ $isMobile }) => ($isMobile ? '8px 10px' : '10px 16px')};
  border-radius: 8px;
  background: ${({ isDark }) => (isDark ? '#1e1e2e' : '#f8f9fc')};
  border: 1px solid ${({ isDark }) => (isDark ? '#2d2d44' : '#e6e6e6')};

  ${({ $isMobile }) => $isMobile && 'overflow-x: auto;'}
`;

/** 面包屑组件样式包装 */
const StyledBreadcrumb = styled(Breadcrumb)<{
  isDark: boolean;
  $isMobile: boolean;
}>`
  /* 链接样式 */
  a {
    color: ${({ isDark }) => (isDark ? '#7ea8ff' : '#2c68ff')};
    transition: color 0.2s ease;

    &:hover {
      color: ${({ isDark }) => (isDark ? '#a0c4ff' : '#1a4fcc')};
    }
  }

  /* 当前项文字 */
  span {
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333')};
  }

  /* 分隔符颜色 */
  .ant-breadcrumb-separator {
    color: ${({ isDark }) => (isDark ? '#555' : '#999')};
  }

  /* HomeFilled 图标 */
  .anticon-home-filled {
    color: ${({ isDark }) => (isDark ? '#7ea8ff' : '#2c68ff')};
  }

  ${({ $isMobile }) =>
    $isMobile &&
    css`
      /* 窄屏禁止换行，超出由容器横向滚动承载深路径 */
      ol {
        flex-wrap: nowrap;
      }

      li {
        flex-shrink: 0;
      }
    `}
`;
