// info Skills 搜索栏组件
import React, { useCallback } from 'react';
import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

// info 搜索栏容器
const SearchBarWrapper = styled.div`
  padding: 16px 32px;
  flex-shrink: 0;

  .skill-search-input .ant-input-affix-wrapper {
    border-radius: 20px;
    border: 1px solid ${Color.BorderColor};
    background: rgba(255, 255, 255, 0.6);
    backdrop-filter: blur(10px);
    padding: 8px 16px;
    transition: all 0.2s ease;

    &:hover,
    &:focus,
    &.ant-input-affix-wrapper-focused {
      border-color: ${Color.Primary};
      box-shadow: 0 0 0 2px ${Color.PrimaryLight};
    }
  }
`;

// info 组件 Props
interface SkillSearchBarProps {
  // info 搜索关键词
  keyword: string;
  // info 关键词变化回调
  onKeywordChange: (keyword: string) => void;
}

export const SkillSearchBar: React.FC<SkillSearchBarProps> = ({
  keyword,
  onKeywordChange,
}) => {
  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onKeywordChange(e.target.value);
    },
    [onKeywordChange],
  );

  return (
    <SearchBarWrapper>
      <Input
        className="skill-search-input"
        placeholder="输入关键词搜索 Skills 市场"
        prefix={<SearchOutlined style={{ color: Color.TextSecondary }} />}
        value={keyword}
        onChange={handleSearchChange}
        allowClear
      />
    </SearchBarWrapper>
  );
};
