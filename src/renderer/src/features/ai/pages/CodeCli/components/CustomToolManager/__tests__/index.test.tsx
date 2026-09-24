// src/renderer/src/features/ai/pages/CodeCli/components/CustomToolManager/__tests__/index.test.tsx
// info CustomToolManager 自定义工具管理组件契约测试
// info 断言添加/编辑（remove+add 两调）/删除对后端 hooks 的调用参数与刷新行为，而非实现细节
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import type { CustomToolDefinition } from '../../../../../../../../../shared/types/binary';
import { CustomToolManager } from '../index';

// info MessageChannel polyfill（jsdom 未提供，antd v6 表单校验异步调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 全量并发跑时渲染/等待链路可能超 jest 默认 5s，放宽到 30s 防超时连锁失败
jest.setTimeout(30000);

// info 列表数据源（每个用例通过 mockCustomTools 覆盖，组件渲染时读取）
let mockCustomTools: CustomToolDefinition[] = [];

// info 增删请求与刷新触发函数
const mockAdd = jest.fn();
const mockRemove = jest.fn();
const mockRefresh = jest.fn();

// info 捕获 confirm 调用并提取 onOk 直接执行（避免 antd Modal.confirm portal 复杂度）
// info 延迟读取 mockConfirm：工厂在模块加载期求值，避免 const 初始化前 TDZ
const mockConfirm = jest.fn((props: { onOk?: () => void | Promise<void> }) => {
  props.onOk?.();
});

jest.mock('../../../../../../../apis/aiRuntime/binary', () => ({
  useBinaryPreferenceQuery: () => [
    { data: { data: { customTools: mockCustomTools, toolStates: {} } } },
    mockRefresh,
    jest.fn(),
  ],
  useCustomToolAdd: () => [{}, mockAdd, jest.fn()],
  useCustomToolRemove: () => [{}, mockRemove, jest.fn()],
}));

jest.mock('../../../../../../../components/confirm', () => ({
  confirm: (...args: Parameters<typeof mockConfirm>) => mockConfirm(...args),
}));

// info mock antd message（保留其余真实 antd 组件，与 ImportConfigModal 测试保持一致）
jest.mock('antd', () => {
  const actual = jest.requireActual('antd');
  return {
    ...actual,
    message: {
      success: jest.fn(),
      warning: jest.fn(),
      error: jest.fn(),
      info: jest.fn(),
    },
  };
});

// info 渲染辅助
function renderManager() {
  return render(<CustomToolManager />);
}

describe('CustomToolManager 自定义工具管理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCustomTools = [];
    // info 后端响应体为 { data: { data: {...} } }（axios 响应体两层 data），实现按 res.data.data.ok 判定成功
    mockAdd.mockResolvedValue({ data: { data: { ok: true } } });
    mockRemove.mockResolvedValue({ data: { data: { ok: true } } });
  });

  it('渲染自定义工具列表', () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.2.3' }];
    renderManager();
    expect(screen.getByText('my-cli')).toBeInTheDocument();
    expect(screen.getByText(/npm:my-cli @ 1\.2\.3/)).toBeInTheDocument();
    // info 行操作按钮存在（变异证明：缺少行渲染时断言失败）
    expect(screen.getByRole('button', { name: /编辑/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /删除/ })).toBeInTheDocument();
  });

  it('空列表渲染空态', () => {
    mockCustomTools = [];
    renderManager();
    expect(
      screen.getByText('暂无自定义工具，点击「添加自定义工具」创建'),
    ).toBeInTheDocument();
  });

  it('添加流程调用 add 并刷新', async () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /添加自定义工具/ }));
    fireEvent.change(screen.getByLabelText('工具名'), { target: { value: 'foo' } });
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'bar' } });
    // info 提交按钮「添加」为两汉字，antd 默认插入空格渲染为「添 加」
    fireEvent.click(screen.getByRole('button', { name: /^添\s*加$/ }));
    await waitFor(() => {
      expect(mockAdd).toHaveBeenCalledWith({
        data: { name: 'foo', tool: 'bar', requestedVersion: undefined },
      });
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('编辑流程先 remove 后 add', async () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.2.3' }];
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
    // info 表单回显旧值
    expect(screen.getByLabelText('工具名')).toHaveValue('my-cli');
    // info 修改工具标识后提交
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'npm:new' } });
    // info 提交按钮「保存」为两汉字，antd 默认插入空格渲染为「保 存」
    fireEvent.click(screen.getByRole('button', { name: /^保\s*存$/ }));
    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith({ data: { name: 'my-cli' } });
      expect(mockAdd).toHaveBeenCalledWith({
        data: { name: 'my-cli', tool: 'npm:new', requestedVersion: '1.2.3' },
      });
      // info 核心契约：编辑必须先 remove 后 add，顺序不可颠倒（变异证明：交换顺序必失败）
      expect(mockRemove.mock.invocationCallOrder[0]).toBeLessThan(
        mockAdd.mock.invocationCallOrder[0],
      );
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('删除流程调用 remove 并刷新', async () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli' }];
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /删除/ }));
    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalled();
      expect(mockRemove).toHaveBeenCalledWith({ data: { name: 'my-cli' } });
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('非法 name 提交不调 add', async () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /添加自定义工具/ }));
    fireEvent.change(screen.getByLabelText('工具名'), { target: { value: 'my cli' } });
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'bar' } });
    // info 提交按钮「添加」为两汉字，antd 默认插入空格渲染为「添 加」
    fireEvent.click(screen.getByRole('button', { name: /^添\s*加$/ }));
    await waitFor(() => {
      expect(message.error).toHaveBeenCalledWith('工具定义格式不正确，请检查工具名与工具标识');
    });
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('重复 name 提交不调 add', async () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli' }];
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /添加自定义工具/ }));
    fireEvent.change(screen.getByLabelText('工具名'), { target: { value: 'my-cli' } });
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'bar' } });
    // info 提交按钮「添加」为两汉字，antd 默认插入空格渲染为「添 加」
    fireEvent.click(screen.getByRole('button', { name: /^添\s*加$/ }));
    await waitFor(() => {
      expect(message.error).toHaveBeenCalledWith('已存在同名自定义工具，请更换名称');
    });
    expect(mockAdd).not.toHaveBeenCalled();
  });
});
