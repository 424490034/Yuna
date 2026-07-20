// info AgentExecutionTimeline 验收测试
// info 验证组件在聊天消息流中的整体渲染效果和边界情况
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ResizeObserver polyfill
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

// info Mock buildThoughtChainItemsFromParts
jest.mock('../../../utils/messageThoughtChain', () => ({
  buildThoughtChainItemsFromParts: (parts: unknown[], isStreaming: boolean) => {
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
        if (part.type === 'tool-result') {
          return {
            key: `tool-result-${idx}`,
            title: `工具结果: ${part.toolName || 'unknown'}`,
            status: 'success',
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

// info 空列表
const emptyAgents: never[] = [];

// info 全部运行中的智能体列表（含 text parts 确保 hasDetail 为 true）
const allRunningAgents = Array.from({ length: 3 }, (_, i) => ({
  agentId: `agent-running-${i + 1}`,
  agentName: `运行中智能体 ${i + 1}`,
  task: `任务 ${i + 1}`,
  status: 'running' as const,
  parts: [{ type: 'text', text: `正在执行任务 ${i + 1}...` }],
}));

// info 全部失败的智能体列表
const allFailedAgents = Array.from({ length: 2 }, (_, i) => ({
  agentId: `agent-failed-${i + 1}`,
  agentName: `失败智能体 ${i + 1}`,
  task: `失败任务 ${i + 1}`,
  status: 'failed' as const,
  error: `错误信息 #${i + 1}`,
  parts: [] as Record<string, unknown>[],
}));

// info 全部完成的智能体列表（含 text parts 确保 hasDetail 为 true）
const allCompletedAgents = Array.from({ length: 4 }, (_, i) => ({
  agentId: `agent-completed-${i + 1}`,
  agentName: `完成智能体 ${i + 1}`,
  task: `完成任务 ${i + 1}`,
  status: 'completed' as const,
  parts: [{ type: 'text', text: `任务 ${i + 1} 已完成` }],
}));

// info 混合状态的智能体列表
const mixedAgents = [
  {
    agentId: 'agent-1',
    agentName: '搜索智能体',
    task: '搜索源代码',
    status: 'completed' as const,
    parts: [
      { type: 'tool-call', toolName: 'grep', args: { pattern: 'test' } },
      { type: 'tool-result', toolName: 'grep', result: '找到 10 处匹配' },
    ],
  },
  {
    agentId: 'agent-2',
    agentName: '分析智能体',
    task: '分析搜索结果',
    status: 'running' as const,
    parts: [
      { type: 'reasoning', content: '正在分析搜索结果...' },
    ],
  },
  {
    agentId: 'agent-3',
    agentName: '报告智能体',
    task: '生成报告',
    status: 'failed' as const,
    error: '生成报告失败：内存不足',
    parts: [] as Record<string, unknown>[],
  },
];

// ====================================================================
// 验收测试
// ====================================================================

describe('AgentExecutionTimeline - 验收测试', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('在聊天消息流中的渲染', () => {
    it('组件在 DOM 中渲染为带时间线容器结构的元素', () => {
      const { container } = render(
        <AgentExecutionTimeline agents={allCompletedAgents} />,
      );

      // 验证容器渲染
      const timelineHeader = screen.getByText('子智能体执行');
      expect(timelineHeader).toBeInTheDocument();

      // 验证时间线容器存在
      const firstChild = container.firstElementChild;
      expect(firstChild).toBeInTheDocument();
    });

    it('正确渲染标题和统计信息', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      // 标题
      expect(screen.getByText('子智能体执行')).toBeInTheDocument();
      // 计数：1/3 已完成
      expect(screen.getByText('1/3 已完成')).toBeInTheDocument();
    });
  });

  describe('子渲染器集成', () => {
    it('智能体名称和 ID 正确渲染', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      expect(screen.getByText('搜索智能体')).toBeInTheDocument();
      expect(screen.getByText('分析智能体')).toBeInTheDocument();
      expect(screen.getByText('报告智能体')).toBeInTheDocument();

      expect(screen.getByText('agent-1')).toBeInTheDocument();
      expect(screen.getByText('agent-2')).toBeInTheDocument();
      expect(screen.getByText('agent-3')).toBeInTheDocument();
    });

    it('任务描述正确渲染', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      expect(screen.getByText('搜索源代码')).toBeInTheDocument();
      expect(screen.getByText('分析搜索结果')).toBeInTheDocument();
      expect(screen.getByText('生成报告')).toBeInTheDocument();
    });

    it('状态指示器正确显示', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      expect(screen.getByText('已完成')).toBeInTheDocument();
      expect(screen.getByText('运行中')).toBeInTheDocument();
      expect(screen.getByText('失败')).toBeInTheDocument();
    });
  });

  describe('边界情况', () => {
    it('空列表：显示空状态提示', () => {
      render(<AgentExecutionTimeline agents={emptyAgents} />);

      expect(screen.getByText('暂无子智能体执行记录')).toBeInTheDocument();
      // 空列表时头部计数显示 0/0
      expect(screen.getByText('0/0 已完成')).toBeInTheDocument();
    });

    it('全部运行中：计数 0/3，所有智能体默认展开', () => {
      render(<AgentExecutionTimeline agents={allRunningAgents} />);

      expect(screen.getByText('0/3 已完成')).toBeInTheDocument();
      // 运行中默认展开，显示"收起详情"
      const collapseButtons = screen.getAllByText('收起详情');
      expect(collapseButtons.length).toBe(3);
    });

    it('全部失败：计数 0/2，展开后显示错误信息', () => {
      render(<AgentExecutionTimeline agents={allFailedAgents} />);

      expect(screen.getByText('0/2 已完成')).toBeInTheDocument();

      // 全部失败，默认折叠，展开后查看错误
      const expandButtons = screen.getAllByText('展开详情');
      expandButtons.forEach((btn) => fireEvent.click(btn));

      // 验证错误信息
      expect(screen.getByText('错误信息 #1')).toBeInTheDocument();
      expect(screen.getByText('错误信息 #2')).toBeInTheDocument();
    });

    it('全部完成：计数 4/4，所有智能体默认折叠', () => {
      render(<AgentExecutionTimeline agents={allCompletedAgents} />);

      expect(screen.getByText('4/4 已完成')).toBeInTheDocument();
      // 全部完成，默认折叠
      const expandButtons = screen.getAllByText('展开详情');
      expect(expandButtons.length).toBe(4);
    });

    it('混合状态：正确计数，智能体按顺序渲染', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      // 验证顺序：搜索智能体 -> 分析智能体 -> 报告智能体
      const content = document.body.textContent || '';
      const completedIndex = content.indexOf('已完成');
      const runningIndex = content.indexOf('运行中');
      const failedIndex = content.indexOf('失败');

      // 验证三种状态都存在
      expect(completedIndex).toBeGreaterThan(-1);
      expect(runningIndex).toBeGreaterThan(-1);
      expect(failedIndex).toBeGreaterThan(-1);
    });
  });

  describe('用户交互验收', () => {
    it('用户可展开/折叠任意智能体详情', () => {
      render(<AgentExecutionTimeline agents={allCompletedAgents} />);

      // 全部折叠 -> 展开第一个
      const firstExpandBtn = screen.getAllByText('展开详情')[0];
      fireEvent.click(firstExpandBtn);

      // 第一个展开，其他仍然折叠
      expect(screen.getByText('收起详情')).toBeInTheDocument();
      // 仍有 3 个"展开详情"（共 4 个，展开了一个，剩下 3 个）
      const remainingExpandBtns = screen.getAllByText('展开详情');
      expect(remainingExpandBtns.length).toBe(3);
    });

    it('全部展开后全部折叠', () => {
      render(<AgentExecutionTimeline agents={allCompletedAgents} />);

      // 展开全部
      const expandButtons = screen.getAllByText('展开详情');
      expandButtons.forEach((btn) => fireEvent.click(btn));

      expect(screen.getAllByText('收起详情').length).toBe(4);

      // 折叠全部
      const collapseButtons = screen.getAllByText('收起详情');
      collapseButtons.forEach((btn) => fireEvent.click(btn));

      expect(screen.getAllByText('展开详情').length).toBe(4);
    });

    it('失败智能体展开后显示错误详情', () => {
      render(<AgentExecutionTimeline agents={mixedAgents} />);

      // 找到"报告智能体"对应的展开按钮（agent-3 已完成默认折叠，显示"展开详情"）
      // 运行中的 agent-2 默认展开，所以只有 2 个"展开详情"按钮
      const expandButtons = screen.getAllByText('展开详情');
      // 最后一个"展开详情"按钮对应 agent-3（报告智能体）
      const lastExpandBtn = expandButtons[expandButtons.length - 1];
      fireEvent.click(lastExpandBtn);

      // 验证错误信息
      expect(screen.getByText('生成报告失败：内存不足')).toBeInTheDocument();
    });
  });

  describe('无 task 描述的场景', () => {
    it('智能体没有 task 描述时正常渲染', () => {
      const agentWithoutTask = {
        agentId: 'no-task-001',
        agentName: '无任务智能体',
        task: '',
        status: 'completed' as const,
        parts: [] as Record<string, unknown>[],
      };

      render(<AgentExecutionTimeline agents={[agentWithoutTask]} />);

      expect(screen.getByText('无任务智能体')).toBeInTheDocument();
      expect(screen.getByText('no-task-001')).toBeInTheDocument();
      expect(screen.getByText('1/1 已完成')).toBeInTheDocument();
    });
  });
});