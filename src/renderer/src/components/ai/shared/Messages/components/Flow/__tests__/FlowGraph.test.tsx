// info FlowGraph 组件测试 — 消息流图渲染（基于 React Flow）
// info 验证空状态、React Flow 容器渲染、节点角色标签

// info jsdom 环境缺少 structuredClone（Node 17+ API），dagre 3.x 内部依赖它
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (val: unknown) => {
    return JSON.parse(JSON.stringify(val));
  };
}

// info jsdom 不提供 ResizeObserver，FlowGraph 内部 useEffect 使用它
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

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
    // info 无消息时显示空状态提示
    render(<FlowGraph messages={[]} />);
    expect(screen.getByText('暂无消息流数据')).toBeInTheDocument();
  });

  it('单条消息渲染 React Flow 容器', () => {
    // info 有消息时渲染 .react-flow 容器而非空状态
    const msg = makeMessage({ id: 'msg-1' });
    const { container } = render(<FlowGraph messages={[msg]} />);
    const reactFlow = container.querySelector('.react-flow');
    expect(reactFlow).toBeInTheDocument();
  });

  it('多条消息渲染节点', () => {
    // info React Flow 应渲染 .react-flow__node 元素
    const msgs = [
      makeMessage({ id: 'msg-1' }),
      makeMessage({ id: 'msg-2', role: 'assistant', content: '回复消息' }),
    ];
    const { container } = render(<FlowGraph messages={msgs} />);
    const nodes = container.querySelectorAll('.react-flow__node');
    expect(nodes.length).toBeGreaterThan(0);
  });

  it('超过 200 条消息时内部截取最后 200 条', () => {
    // info buildFlowGraph 固定 slice(-200)，FlowGraph 组件层不接收 maxNodes 参数
    const msgs = Array.from({ length: 210 }, (_, i) =>
      makeMessage({ id: `msg-${i}`, content: `消息 ${i}` }),
    );
    const { container } = render(<FlowGraph messages={msgs} />);
    // info 应渲染 React Flow 容器（不崩溃）
    const reactFlow = container.querySelector('.react-flow');
    expect(reactFlow).toBeInTheDocument();
    // info 最后一条消息 msg-209 的预览文本应出现
    expect(screen.getByText('消息 209')).toBeInTheDocument();
  });

  it('正确渲染消息角色标签', () => {
    // info FlowNode 内 ROLE_LABELS 输出"用户"/"助手"/"系统"
    // info FlowLegend 也渲染"用户"/"助手"图例，故用 getAllByText
    const msgs = [
      makeMessage({ id: 'msg-1', role: 'user' }),
      makeMessage({ id: 'msg-2', role: 'assistant', content: 'AI 回复' }),
      makeMessage({ id: 'msg-3', role: 'system', content: '系统提示' }),
    ];
    render(<FlowGraph messages={msgs} />);
    // info 角色标签至少出现一次（节点 + 图例）
    expect(screen.getAllByText('用户').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('助手').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('系统')).toBeInTheDocument();
  });

  it('点击节点触发 onNodeClick', () => {
    // info FlowNode 内部 NodeCard onClick 调用 nodeData.onClick(messageId, messageId)
    const onNodeClick = jest.fn();
    const msg = makeMessage({ id: 'msg-1' });
    const { container } = render(<FlowGraph messages={[msg]} onNodeClick={onNodeClick} />);
    // info 点击节点内部的卡片 div（NodeCard 根 div，第一个子元素）
    const node = container.querySelector('.react-flow__node');
    expect(node).toBeInTheDocument();
    const card = node?.querySelector('div');
    expect(card).toBeInTheDocument();
    if (card) {
      fireEvent.click(card);
      expect(onNodeClick).toHaveBeenCalledWith('msg-1', 'msg-1');
    }
  });

  it('渲染 Controls 和 MiniMap（React Flow 子组件）', () => {
    // info React Flow 应渲染控制按钮和小地图
    const msg = makeMessage({ id: 'msg-1' });
    const { container } = render(<FlowGraph messages={[msg]} />);
    // info Controls 渲染 .react-flow__controls
    const controls = container.querySelector('.react-flow__controls');
    expect(controls).toBeInTheDocument();
    // info MiniMap 渲染 .react-flow__minimap
    const minimap = container.querySelector('.react-flow__minimap');
    expect(minimap).toBeInTheDocument();
  });
});
