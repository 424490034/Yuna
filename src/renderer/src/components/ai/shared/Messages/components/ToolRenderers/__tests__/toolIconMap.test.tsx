// info 工具图标映射系统测试
import React from 'react';
import { create, act } from 'react-test-renderer';
import { getToolIcon } from '../toolIconMap';

// info 渲染图标为 JSON 可序列化形式以便断言
function getIconType(toolName: string): string {
  const icon = getToolIcon(toolName);
  let tree: ReturnType<typeof create> | null = null;
  act(() => {
    tree = create(<>{icon}</>);
  });
  const node = tree!.root.findByType('span');
  // info antd Icon 渲染为 span，其 className 包含 anticon 前缀
  const className = node.props.className || '';
  // info 提取图标名（如 anticon-code -> code）
  const match = className.match(/anticon-(\S+)/);
  return match ? match[1] : '';
}

describe('toolIconMap', () => {
  it('bash 工具映射到 CodeOutlined', () => {
    expect(getIconType('bash')).toBe('code');
  });

  it('read 工具映射到 FileTextOutlined', () => {
    expect(getIconType('read')).toBe('file-text');
  });

  it('write 工具映射到 EditOutlined', () => {
    expect(getIconType('write')).toBe('edit');
  });

  it('edit 工具映射到 DiffOutlined', () => {
    expect(getIconType('edit')).toBe('diff');
  });

  it('grep 工具映射到 SearchOutlined', () => {
    expect(getIconType('grep')).toBe('search');
  });

  it('web_search 工具映射到 GlobalOutlined', () => {
    expect(getIconType('web_search')).toBe('global');
  });

  it('skill 工具映射到 ThunderboltOutlined', () => {
    expect(getIconType('skill')).toBe('thunderbolt');
  });

  it('mcp_ 前缀工具映射到 ApiOutlined', () => {
    expect(getIconType('mcp_custom_tool')).toBe('api');
  });

  it('未知工具映射到 ToolOutlined', () => {
    expect(getIconType('unknown_tool')).toBe('tool');
  });

  it('工具名大小写不敏感', () => {
    expect(getIconType('BASH')).toBe('code');
    expect(getIconType('Read')).toBe('file-text');
  });
});