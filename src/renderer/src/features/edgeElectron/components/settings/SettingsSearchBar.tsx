import { SearchOutlined } from '@ant-design/icons';
import { memo, useCallback } from 'react';
import type { ChangeEvent } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';

// info 设置搜索框属性
interface SettingsSearchBarProps {
  // info 搜索关键词
  value: string;
  // info 搜索关键词变更
  onChange: (value: string) => void;
}

// info 设置搜索框组件
export const SettingsSearchBar = memo<SettingsSearchBarProps>(({ value, onChange }) => {
  // info 处理搜索输入
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      onChange(event.target.value);
    },
    [onChange],
  );

  return (
    <SearchWrapper>
      <SearchOutlined />
      <SearchInput
        value={value}
        onChange={handleChange}
        placeholder="搜索设置"
        type="text"
      />
    </SearchWrapper>
  );
});

SettingsSearchBar.displayName = 'SettingsSearchBar';

// info 搜索框容器
const SearchWrapper = styled.div`
  width: min(720px, 100%);
  height: 44px;
  display: flex;
  align-items: center;
  gap: 12px;
  border-radius: 22px;
  padding: 0 18px;
  color: ${Color.BookmarkDrawerTextSecondary};
  background: ${Color.BookmarkDrawerIconBackground};
  box-shadow: inset 0 0 0 1px transparent;

  &:focus-within {
    background: ${Color.WhiteBg};
    box-shadow: inset 0 0 0 2px ${Color.BookmarkDrawerFocus};
  }
`;

// info 搜索输入框
const SearchInput = styled.input`
  flex: 1;
  height: 100%;
  border: none;
  padding: 0;
  outline: none;
  color: ${Color.BookmarkDrawerTextPrimary};
  background: transparent;
  font-size: ${FontSize.Medium};

  &::placeholder {
    color: ${Color.BookmarkDrawerTextSecondary};
  }
`;
