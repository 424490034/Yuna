// info MCP Server 过滤栏组件
import React from 'react';
import { Select } from 'antd';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';

const FilterWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

const FilterSelect = styled(Select)`
  min-width: 120px;
  font-size: ${FontSize.Small};
`;

export interface FilterOption {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

interface FilterBarProps {
  filters: FilterOption[];
  values: Record<string, string | undefined>;
  onChange: (key: string, value: string | undefined) => void;
  size?: 'small' | 'middle' | 'large';
}

export const FilterBar: React.FC<FilterBarProps> = ({ filters, values, onChange, size = 'small' }) => {
  return (
    <FilterWrapper>
      {filters.map((f) => (
        <FilterSelect
          key={f.key}
          size={size}
          allowClear
          placeholder={f.label}
          value={values[f.key]}
          options={f.options}
          onChange={(val) => onChange(f.key, val as string | undefined)}
        />
      ))}
    </FilterWrapper>
  );
};