// info PromptManager 页面回归测试
// info 覆盖列表渲染、搜索过滤、loading、错误重试与空态，不修改视觉实现

import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { Prompt } from '../types';

// info usePrompts 返回值构造器，测试按需覆盖列表状态
interface MockUsePromptsResult {
  search: string;
  setSearch: jest.Mock;
  editPrompt: Prompt | null;
  editDialogOpen: boolean;
  saving: boolean;
  listResult: {
    data?: { data?: Prompt[] };
    loading: boolean;
    error: { message?: string } | null;
  };
  openCreate: jest.Mock;
  openEdit: jest.Mock;
  closeEdit: jest.Mock;
  save: jest.Mock;
  handleDelete: jest.Mock;
  refresh: jest.Mock;
}

// info 页面级 usePrompts 桩
const mockUsePrompts = jest.fn<MockUsePromptsResult, []>();

// info 隔离页面 hook，聚焦渲染与交互
jest.mock('../hooks/usePrompts', () => ({
  usePrompts: () => mockUsePrompts(),
}));

// info 隔离编辑弹窗，避免无关的 antd 弹窗告警
jest.mock('../components/PromptEditDialog', () => ({
  PromptEditDialog: () => null,
}));

import { PromptManagerPage } from '../index';

// info 测试用 Prompt 列表
const promptList: Prompt[] = [
  {
    id: 'p1',
    title: 'Alpha Prompt',
    content: 'Alpha content',
    orderKey: '1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'p2',
    title: 'Beta Prompt',
    content: 'Beta content',
    orderKey: '2',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

// info 构造页面 hook 返回值
const createHookResult = (
  overrides: Partial<MockUsePromptsResult> = {},
): MockUsePromptsResult => ({
  search: '',
  setSearch: jest.fn(),
  editPrompt: null,
  editDialogOpen: false,
  saving: false,
  listResult: {
    data: { data: promptList },
    loading: false,
    error: null,
  },
  openCreate: jest.fn(),
  openEdit: jest.fn(),
  closeEdit: jest.fn(),
  save: jest.fn(),
  handleDelete: jest.fn(),
  refresh: jest.fn(),
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('PromptManagerPage 宿主源回归', () => {
  it('渲染宿主列表数据', () => {
    mockUsePrompts.mockReturnValue(createHookResult());

    render(<PromptManagerPage />);

    expect(screen.getByText('Alpha Prompt')).toBeInTheDocument();
    expect(screen.getByText('Beta Prompt')).toBeInTheDocument();
    expect(screen.getByText('Alpha content')).toBeInTheDocument();
  });

  it('按搜索词过滤列表', () => {
    mockUsePrompts.mockReturnValue(createHookResult({ search: 'beta' }));

    render(<PromptManagerPage />);

    expect(screen.queryByText('Alpha Prompt')).toBeNull();
    expect(screen.getByText('Beta Prompt')).toBeInTheDocument();
  });

  it('loading 时展示加载态而不是列表', () => {
    mockUsePrompts.mockReturnValue(
      createHookResult({
        listResult: { loading: true, error: null },
      }),
    );

    render(<PromptManagerPage />);

    expect(screen.getByText('加载中...')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Prompt')).toBeNull();
  });

  it('错误时展示错误信息并可重试', () => {
    const refresh = jest.fn();
    mockUsePrompts.mockReturnValue(
      createHookResult({
        listResult: {
          loading: false,
          error: { message: '宿主列表请求失败' },
        },
        refresh,
      }),
    );

    render(<PromptManagerPage />);

    expect(screen.getByText('加载失败')).toBeInTheDocument();
    expect(screen.getByText('宿主列表请求失败')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /重\s*试/ }));

    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('空列表时展示新增引导', () => {
    mockUsePrompts.mockReturnValue(
      createHookResult({
        listResult: { data: { data: [] }, loading: false, error: null },
      }),
    );

    render(<PromptManagerPage />);

    expect(screen.getByText('暂无 Prompt，点击上方按钮添加')).toBeInTheDocument();
  });

  it('点击添加按钮调用创建入口', () => {
    const openCreate = jest.fn();
    mockUsePrompts.mockReturnValue(createHookResult({ openCreate }));

    render(<PromptManagerPage />);

    fireEvent.click(screen.getByRole('button', { name: /添加 Prompt/ }));

    expect(openCreate).toHaveBeenCalledTimes(1);
  });
});
