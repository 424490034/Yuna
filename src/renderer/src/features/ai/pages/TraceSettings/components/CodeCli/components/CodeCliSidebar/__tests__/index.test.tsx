// src/renderer/src/features/ai/pages/TraceSettings/components/CodeCli/components/CodeCliSidebar/__tests__/index.test.tsx
// info CodeCliSidebar 自定义工具行渲染与选中回调的契约测试
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ToolOutlined } from '@ant-design/icons';
import type { CliToolOption, VersionStatus } from '../../../types';
import { CodeCliSidebar } from '../../CodeCliSidebar';

// info 空版本状态（未安装时不渲染状态标签，聚焦行渲染契约）
const emptyStatus: Record<string, VersionStatus> = {};

// info 内置工具行 + 自定义工具行（value/label = customDef.name，通用图标）
const tools: readonly CliToolOption[] = [
  { value: 'claude-code', label: 'Claude Code', icon: ToolOutlined },
  { value: 'my-cli', label: 'my-cli', icon: ToolOutlined },
];

// info 渲染辅助（默认选中内置工具，验证自定义行非选中基线）
function renderSidebar(selectedCliTool = 'claude-code', onSelectTool = jest.fn()) {
  return render(
    <CodeCliSidebar
      tools={tools}
      selectedCliTool={selectedCliTool}
      onSelectTool={onSelectTool}
      statuses={emptyStatus}
      installingTools={new Set()}
      upgradingTools={new Set()}
      providerSummaries={{}}
    />,
  );
}

describe('CodeCliSidebar 自定义工具行', () => {
  it('渲染自定义工具行', () => {
    renderSidebar();
    // info 自定义工具行 label 可见（value/label = customDef.name）
    expect(screen.getByText('my-cli')).toBeInTheDocument();
    // info 内置行 + 自定义行共两行（变异证明：tools 未并入自定义行时断言失败）
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('点击自定义工具行触发 onSelectTool(my-cli)', () => {
    const mockSelect = jest.fn();
    renderSidebar('claude-code', mockSelect);
    fireEvent.click(screen.getByText('my-cli'));
    expect(mockSelect).toHaveBeenCalledWith('my-cli');
  });

  it('选中自定义工具行高亮（aria-selected）', () => {
    renderSidebar('my-cli');
    // info 选中行 aria-selected=true，未选中内置行 aria-selected=false
    expect(screen.getByText('my-cli').closest('button')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Claude Code').closest('button')).toHaveAttribute(
      'aria-selected',
      'false',
    );
  });
});
