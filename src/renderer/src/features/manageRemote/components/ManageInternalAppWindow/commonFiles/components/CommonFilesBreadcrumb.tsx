import { memo, useCallback } from 'react';
import type { MouseEvent } from 'react';
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';
import type { CommonFilesBreadcrumbItem } from '../types';

// info 面包屑组件参数
export type CommonFilesBreadcrumbProps = {
  items: CommonFilesBreadcrumbItem[];
  onOpenPath: (path: string) => void;
};

// info 常用文件面包屑导航
export const CommonFilesBreadcrumb = memo(function CommonFilesBreadcrumb({
  items,
  onOpenPath,
}: CommonFilesBreadcrumbProps) {
  // info 点击面包屑节点
  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>, path: string) => {
      event.preventDefault();
      onOpenPath(path);
    },
    [onOpenPath],
  );

  return (
    <BreadcrumbWrap>
      {items.map((item, index) => (
        <BreadcrumbPart key={item.path}>
          {index > 0 ? <Separator>/</Separator> : null}
          <BreadcrumbButton
            type="button"
            $active={index === items.length - 1}
            onClick={(event) => handleClick(event, item.path)}
          >
            {item.name}
          </BreadcrumbButton>
        </BreadcrumbPart>
      ))}
    </BreadcrumbWrap>
  );
});

// info 面包屑外层容器
const BreadcrumbWrap = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 6px;
  font-size: ${FontSize.Medium};
`;

// info 面包屑单项容器
const BreadcrumbPart = styled.span`
  display: inline-flex;
  align-items: center;
  min-width: 0;
`;

// info 面包屑分隔符
const Separator = styled.span`
  margin-right: 6px;
  color: var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45));
`;

// info 面包屑按钮
const BreadcrumbButton = styled.button<{ $active: boolean }>`
  max-width: 180px;
  border: 0;
  border-radius: 10px;
  padding: 6px 10px;
  overflow: hidden;
  color: ${({ $active }) =>
    $active
      ? 'var(--theme-window-text-primary, rgba(0, 0, 0, 0.88))'
      : 'var(--theme-window-text-secondary, rgba(0, 0, 0, 0.45))'};
  background: ${({ $active }) =>
    $active ? 'var(--theme-window-surface-soft, rgba(0, 0, 0, 0.04))' : 'transparent'};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;

  &:hover,
  &:focus-visible {
    background: rgba(0, 0, 0, 0.06);
    outline: none;
  }
`;
