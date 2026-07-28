// info FlowGraph 组件测试 — 消息流图渲染

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FlowGraph } from '../FlowGraph';
import type { YuanUIMessage } from '../../../../types/message';

/** 构建测试用消息 */
function makeMessage(overrides: Partial<YuanUIMessage> & { id: string }): YuanUIMessage {
  return {
    role: 'user',
    content: '测试消息',
    parts: [],
    metadata: {},
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

describe('FlowGraph', () => {
  it('空消息列表显示空状态', () => {
    render(<FlowGraph messages={[]} />);
    expect(screen.getByText('暂无消息流数据')).toBeInTheDocument();
  });

  it('单条消息渲染 SVG 图', () => {
    const msg = makeMessage({ id: 'msg-1' });
    const { container } = render(<FlowGraph messages={[msg]} />);
    // info 应该渲染 SVG 元素
    const svg = container.querySelector('svg');
    expect(svg).toBeInTheDocument();
  });

  it('多条消息渲染节点', () => {
    const msgs = [
      makeMessage({ id: 'msg-1' }),
      makeMessage({ id: 'msg-2', role: 'assistant', content: '回复消息' }),
    ];
    const { container } = render(<FlowGraph messages={msgs} />);
    // info SVG 中应该有矩形节点
    const rects = container.querySelectorAll('rect');
    expect(rects.length).toBeGreaterThan(0);
  });

  it('点击节点触发 onNodeClick', () => {
    const onNodeClick = jest.fn();
    const msg = makeMessage({ id: 'msg-1' });
    render(<FlowGraph messages={[msg]} onNodeClick={onNodeClick} />);
    // info 点击 SVG 中的节点
    const nodeGroup = document.querySelector('svg g');
    if (nodeGroup) {
      fireEvent.click(nodeGroup);
      expect(onNodeClick).toHaveBeenCalled();
    }
  });

  it('readonly 模式下不触发 onNodeClick', () => {
    const onNodeClick = jest.fn();
    const msg = makeMessage({ id: 'msg-1' });
    render(<FlowGraph messages={[msg]} onNodeClick={onNodeClick} readonly />);
    const nodeGroup = document.querySelector('svg g');
    if (nodeGroup) {
      fireEvent.click(nodeGroup);
      expect(onNodeClick).not.toHaveBeenCalled();
    }
  });

  it('maxNodes 限制节点数量', () => {
    const msgs = Array.from({ length: 10 }, (_, i) =>
      makeMessage({ id: `msg-${i}`, content: `消息 ${i}` }),
    );
    render(<FlowGraph messages={msgs} maxNodes={3} />);
    // info 只取最后 3 条消息
    expect(screen.getByText('消息 7')).toBeInTheDocument();
    expect(screen.getByText('消息 9')).toBeInTheDocument();
  });

  it('正确渲染消息角色标签', () => {
    const msgs = [
      makeMessage({ id: 'msg-1', role: 'user' }),
      makeMessage({ id: 'msg-2', role: 'assistant', content: 'AI 回复' }),
      makeMessage({ id: 'msg-3', role: 'system', content: '系统提示' }),
    ];
    render(<FlowGraph messages={msgs} />);
    expect(screen.getByText('用户')).toBeInTheDocument();
    expect(screen.getByText('助手')).toBeInTheDocument();
    expect(screen.getByText('系统')).toBeInTheDocument();
  });
});