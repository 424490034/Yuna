import React, { memo } from 'react';
import styled from 'styled-components';
import { SearchOutlined } from '@ant-design/icons';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';

/**
 * 搜索属性
 */
interface BookmarkDrawerSearchProps {
  /** 搜索文本 */
  value: string;

  /** 搜索变更 */
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

/**
 * 搜索区容器
 */
const SearchWrap = styled.div`
  padding: 8px 10px;
  flex-shrink: 0;
`;

/**
 * 搜索框容器
 */
const SearchBox = styled.label`
  height: 36px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  border-radius: 18px;
  background: ${Color.BookmarkDrawerSearchBackground};
  border: 1px solid transparent;
  color: ${Color.BookmarkDrawerTextSecondary};

  &:focus-within {
    border-color: ${Color.BookmarkDrawerFocus};
  }
`;

/**
 * 搜索输入框
 */
const SearchInput = styled.input`
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: ${Color.BookmarkDrawerTextPrimary};
  font-size: ${FontSize.Small};

  &::placeholder {
    color: ${Color.BookmarkDrawerTextSecondary};
  }
`;

/**
 * 书签抽屉搜索框
 */
export const BookmarkDrawerSearch = memo<BookmarkDrawerSearchProps>(({ value, onChange }) => {
  return (
    <SearchWrap>
      <SearchBox>
        <SearchOutlined aria-hidden />
        <SearchInput aria-label="搜索书签" value={value} onChange={onChange} placeholder="搜索书签" />
      </SearchBox>
    </SearchWrap>
  );
});

BookmarkDrawerSearch.displayName = 'BookmarkDrawerSearch';
