import { MouseEvent, memo, useCallback, useMemo } from 'react';
import styled from 'styled-components';

type LaunchpadPaginationProps = {
  pageCount: number;
  currentPage: number;
  onPageChange: (page: number) => void;
};

/** 分页指示器组件，使用 memo 避免父组件状态变化时的不必要重渲染 */
export const LaunchpadPagination = memo(({
  pageCount,
  currentPage,
  onPageChange,
}: LaunchpadPaginationProps) => {
  const pages = useMemo(() => {
    return Array.from({ length: pageCount }, (_, index) => index);
  }, [pageCount]);

  const handlePageChange = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const pageValue = Number(event.currentTarget.dataset.page);

      if (Number.isNaN(pageValue)) return;

      onPageChange(pageValue);
    },
    [onPageChange],
  );

  if (pageCount <= 1) return null;

  return (
    <PaginationWrap>
      {pages.map((page) => (
        <PageDot
          key={page}
          type="button"
          data-page={page}
          aria-label={`切换到第 ${page + 1} 页`}
          aria-current={page === currentPage ? 'page' : undefined}
          $active={page === currentPage}
          onClick={handlePageChange}
        />
      ))}
    </PaginationWrap>
  );
});

LaunchpadPagination.displayName = 'LaunchpadPagination';

const PaginationWrap = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  min-height: 18px;
`;

/* info WacOS 页点（launchpad.rs:1194-1198）：radius 4、pitch 24、
   alpha 0.35 + 0.55·active；当前页实心 */
const PageDot = styled.button<{ $active: boolean }>`
  width: 8px;
  height: 8px;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, ${(props) => (props.$active ? 0.9 : 0.35)});
  cursor: pointer;
  transition: background 0.18s ease, transform 0.18s ease;

  ${(props) => (props.$active ? 'transform: scale(1.25);' : '')}

  &:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.68);
    outline-offset: 4px;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;
