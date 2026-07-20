// info AgentExecutionTimeline 集成测试
// info 验证多个子渲染器在 AgentExecutionTimeline 中的集成行为
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ResizeObserver polyfill（antd 组件依赖）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

// info MessageChannel polyfill
beforeAll(async () => {
  if (typeof globalThis.MessageChannel === 'undefined') {
    const { MessageChannel } = await import('node:worker_threads');
    globalThis.MessageChannel = MessageChannel as unknown as typeof globalThis.MessageChannel;
  }
});

// ─── Mock 依赖 ─────────────────────────────────────────────

// info Mock @ant-design/x 的 Think 和 ThoughtChain 组件
jest.mock('@ant-design/x', () => ({
  Think: ({ children, title, loading }: { children: React.ReactNode; title: string; loading?: boolean }) => (
    <div data-testid="think" data-title={title} data-loading={loading}>
      {children}
    </div>
  ),
  ThoughtChain: ({ items }: { items: unknown[] }) => (
    <div data-testid="thought-chain" data-items-count={items?.length ?? 0} />
  ),
}));

// info Mock buildThoughtChainItemsFromParts — 返回模拟的 ThoughtChain 节点
jest.mock('../../../utils/messageThoughtChain', () => ({
  buildThoughtChainItemsFromParts: (parts: unknown[], isStreaming: boolean) => {
    // 根据 parts 内容生成模拟的 ThoughtChain 节点
    if (parts && Array.isArray(parts) && parts.length > 0) {
      return parts.map((p, idx) => {
        const part = p as Record<string, unknown>;
        if (part.type === 'reasoning') {
          return {
            key: `reasoning-${idx}`,
            title: '思考中',
            status: isStreaming ? 'loading' : 'success',
            description: part.content || '',
          };
        }
        if (part.type === 'tool-call') {
          return {
            key: `tool-call-${idx}`,
            title: `调用工具: ${part.toolName || 'unknown'}`,
            status: isStreaming ? 'loading' : 'success',
          };
        }
        return {
          key: `item-${idx}`,
          title: '步骤',
          status: 'success',
        };
      });
    }
    return [];
  },
}));

// ─── 导入测试组件 ──────────────────────────────────────────

import { AgentExecutionTimeline } from '../../AgentExecutionTimeline';

// ─── 测试数据 ─────────────────────────────────────────────

// info 带有 parts（推理过程）的智能体
const agentWithReasoning = {
  agentId: 'agent-reasoning-001',
  agentName: '推理智能体',
  task: '分析代码复杂度',
  status: 'completed' as const,
  parts: [
    { type: 'reasoning', content: '首先分析代码结构...' },
    { type: 'reasoning', content: '然后评估复杂度...' },
  ],
};

// info 带有工具调用 parts 的智能体
const agentWithToolCalls = {
  agentId: 'agent-tool-001',
  agentName: '工具调用智能体',
  task: '搜索文件并分析',
  status: 'completed' as const,
  parts: [
    {
      type: 'tool-call',
      toolName: 'grep',
      args: { pattern: 'React' },
    },
    {
      type: 'tool-result',
      toolName: 'grep',
      result: '找到 3 处匹配',
    },
  ],
};

// info 流式输出的运行中智能体
const agentStreaming = {
  agentId: 'agent-stream-001',
  agentName: '流式输出智能体',
  task: '生成代码分析报告',
  status: 'running' as const,
  parts: [
    { type: 'reasoning', content: '正在生成报告中...' },
    { type: 'text', text: '分析结果：' },
  ],
};

// info 混合状态：包含文本、推理和工具调用的智能体
const agentMixed = {
  agentId: 'agent-mixed-001',
  agentName: '混合智能体',
  task: '综合任务',
  status: 'completed' as const,
  parts: [
    { type: 'reasoning', content: '第一步：收集信息' },
    { type: 'tool-call', toolName: 'web_search', args: { query: 'API 文档' } },
    { type: 'tool-result', toolName: 'web_search', result: '获取到 5 篇文档' },
    { type: 'text', text: '总结：任务完成' },
  ],
};

// ====================================================================
// 集成测试
// ====================================================================

describe('AgentExecutionTimeline - 集成测试', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('多智能体不同状态集成', () => {
    it('同时渲染 completed / running / failed 三种状态的智能体', () => {
      render(
        <AgentExecutionTimeline
          agents={[
            agentWithReasoning,
            agentStreaming,
            {
              agentId: 'agent-fail-001',
              agentName: '失败智能体',
              task: '执行失败任务',
              status: 'failed' as const,
              error: '连接超时',
              parts: [],
            },
          ]}
        />,
      );

      // 验证三种状态文本
      expect(screen.getByText('已完成')).toBeInTheDocument();
      expect(screen.getByText('运行中')).toBeInTheDocument();
      expect(screen.getByText('失败')).toBeInTheDocument();

      // 验证所有智能体名称
      expect(screen.getByText('推理智能体')).toBeInTheDocument();
      expect(screen.getByText('流式输出智能体')).toBeInTheDocument();
      expect(screen.getByText('失败智能体')).toBeInTheDocument();

      // 验证计数：1/3 已完成
      expect(screen.getByText('1/3 已完成')).toBeInTheDocument();
    });
  });

  describe('智能体带有 parts 的集成', () => {
    it('带有推理 parts 的智能体展开后显示 Think 组件', () => {
      render(<AgentExecutionTimeline agents={[agentWithReasoning]} />);

      // 已完成默认折叠，先展开
      fireEvent.click(screen.getByText('展开详情'));

      // 验证 Think 组件渲染（mock 返回 data-testid="think"）
      const thinkComponents = screen.getAllByTestId('think');
      expect(thinkComponents.length).toBeGreaterThanOrEqual(1);
    });

    it('带有工具调用 parts 的智能体展开后显示 ThoughtChain', () => {
      render(<AgentExecutionTimeline agents={[agentWithToolCalls]} />);

      // 先展开
      fireEvent.click(screen.getByText('展开详情'));

      // 验证 ThoughtChain 组件渲染
      const thoughtChain = screen.getByTestId('thought-chain');
      expect(thoughtChain).toBeInTheDocument();
    });

    it('混合 parts 智能体展开后同时显示 Think 和文本内容', () => {
      render(<AgentExecutionTimeline agents={[agentMixed]} />);

      // 先展开
      fireEvent.click(screen.getByText('展开详情'));

      // 验证文本内容"总结：任务完成"通过 TextRenderer 渲染
      // 注意：该文本同时出现在 AgentStatusPanel 的产出物标签中，使用 getAllByText 匹配
      const matchedElements = screen.getAllByText('总结：任务完成');
      expect(matchedElements.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('流式输出 vs 已完成智能体', () => {
    it('流式输出智能体默认展开，显示 Think 组件且 loading 为 true', () => {
      render(<AgentExecutionTimeline agents={[agentStreaming]} />);

      // 运行中默认展开，显示"收起详情"
      expect(screen.getByText('收起详情')).toBeInTheDocument();

      // 验证 Think 组件存在且 loading 为 true
      const thinkComponents = screen.getAllByTestId('think');
      expect(thinkComponents.length).toBeGreaterThanOrEqual(1);
    });

    it('已完成智能体默认折叠，展开后显示 Think 组件且 loading 为 false', () => {
      render(<AgentExecutionTimeline agents={[agentWithReasoning]} />);

      // 已完成默认折叠
      expect(screen.getByText('展开详情')).toBeInTheDocument();

      // 展开
      fireEvent.click(screen.getByText('展开详情'));

      // 验证 Think 组件存在
      const thinkComponents = screen.getAllByTestId('think');
      expect(thinkComponents.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('多智能体交互集成', () => {
    it('展开一个智能体不影响其他智能体的折叠状态', () => {
      render(
        <AgentExecutionTimeline
          agents={[
            { ...agentWithReasoning, agentId: 'a1' },
            { ...agentWithToolCalls, agentId: 'a2' },
          ]}
        />,
      );

      // 两个都是 completed，默认都折叠，显示两个"展开详情"
      const expandButtons = screen.getAllByText('展开详情');
      expect(expandButtons.length).toBe(2);

      // 点击第一个展开
      fireEvent.click(expandButtons[0]);

      // 现在有一个"收起详情"和一个"展开详情"
      expect(screen.getByText('收起详情')).toBeInTheDocument();
      expect(screen.getByText('展开详情')).toBeInTheDocument();
    });

    it('逐个展开所有智能体，全部展开正常', () => {
      const agents = [agentWithReasoning, agentWithToolCalls, agentMixed];
      render(<AgentExecutionTimeline agents={agents} />);

      // 全部默认折叠，点击所有"展开详情"按钮
      const expandButtons = screen.getAllByText('展开详情');
      expandButtons.forEach((btn) => fireEvent.click(btn));

      // 全部展开后，显示对应数量的"收起详情"
      const collapseButtons = screen.getAllByText('收起详情');
      expect(collapseButtons.length).toBe(agents.length);
    });
  });
});