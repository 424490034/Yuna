// info MCP Server 搜索栏组件
import React from 'react';
import { Input } from 'antd';
import styled from 'styled-components';

const { Search } = Input;

const SearchWrapper = styled.div`
  display: flex;
  align-items: center;
  max-width: 320px;
`;

interface CollapsibleSearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export const CollapsibleSearchBar: React.FC<CollapsibleSearchBarProps> = ({
  value,
  onChange,
  placeholder = '搜索 Server 名称...',
}) => {
  return (
    <SearchWrapper>
      <Search
        allowClear
        size="small"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onSearch={(val) => onChange(val)}
        style={{ width: '100%' }}
      />
    </SearchWrapper>
  );
};