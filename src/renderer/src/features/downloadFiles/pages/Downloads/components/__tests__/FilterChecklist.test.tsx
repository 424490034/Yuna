import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { setCurrentLocale } from '../../../../i18n';
import { FilterChecklist } from '../FilterChecklist';

beforeAll(() => {
  setCurrentLocale('en');
});

describe('FilterChecklist 多选 typeahead', () => {
  /** 选项 */
  const options = [
    { key: 'http', label: 'HTTP', count: 3 },
    { key: 'bt', label: 'BT', count: 2 },
    { key: 'magnet', label: 'Magnet', count: 1 },
  ];

  it('输入关键词后仅显示匹配选项', () => {
    render(
      <FilterChecklist
        title="按类型筛选"
        options={options}
        selectedKeys={[]}
        onToggle={jest.fn()}
        onClear={jest.fn()}
        searchable
      />,
    );

    expect(screen.getByText('HTTP')).toBeInTheDocument();
    expect(screen.getByText('BT')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search options'), {
      target: { value: 'mag' },
    });

    expect(screen.queryByText('HTTP')).not.toBeInTheDocument();
    expect(screen.queryByText('BT')).not.toBeInTheDocument();
    expect(screen.getByText('Magnet')).toBeInTheDocument();
  });

  it('无匹配项时展示空结果提示', () => {
    render(
      <FilterChecklist
        title="按类型筛选"
        options={options}
        selectedKeys={[]}
        onToggle={jest.fn()}
        onClear={jest.fn()}
        searchable
      />,
    );

    fireEvent.change(screen.getByLabelText('Search options'), {
      target: { value: 'unknown' },
    });

    expect(screen.getByText('No matching options')).toBeInTheDocument();
  });

  it('未开启搜索时不渲染搜索框并保持多选切换', () => {
    const onToggle = jest.fn();
    render(
      <FilterChecklist
        title="按类型筛选"
        options={options}
        selectedKeys={['bt']}
        onToggle={onToggle}
        onClear={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText('Search options')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Magnet'));
    expect(onToggle).toHaveBeenCalledWith('magnet');
  });
});
