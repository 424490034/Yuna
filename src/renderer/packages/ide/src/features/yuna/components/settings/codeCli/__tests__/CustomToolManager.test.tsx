/**
 * CustomToolManager.test — 自定义工具管理组件契约测试
 * 覆盖：空态提示 / 列表渲染 / 添加成功触发变更回调 / 编辑先 remove 后 add / 删除需 confirm / 校验拦截
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { CustomToolDefinition } from '../../../../../../../../agent-chat/src/vendor/shared/types/binary';
import { CustomToolManager } from '../../../../../../../../agent-chat/src/components/settings/codeCli/CustomToolManager';

// info MessageChannel polyfill（jsdom 未提供，antd 表单校验异步调度依赖）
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

// info 上下文化 message 句柄 mock（断言错误提示）
const mockMessage = { success: jest.fn(), warning: jest.fn(), error: jest.fn(), info: jest.fn() };

// info 捕获 confirm 调用并提取 onOk 直接执行（避免 antd Modal.confirm portal 复杂度）
const mockConfirm = jest.fn((props: { onOk?: () => void | Promise<void> }) => {
  props.onOk?.();
});

// info mock antd App 上下文桥（message/modal 句柄可控可断言）
jest.mock('../../../../../../../../agent-chat/src/components/settings/codeCli/useAntdStatic', () => ({
  useAntdStatic: () => ({ message: mockMessage, modal: { confirm: mockConfirm } }),
}));

// info 统一确认框改为受控壳实现：直接执行 onOk 以复用同步断言
jest.mock('../../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells', () => {
  const actual = jest.requireActual('../../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells');
  return {
    ...actual,
    settingsOverlayConfirm: jest.fn((options: { onOk?: () => void | Promise<void> }) => {
      options.onOk?.();
    }),
  };
});

// info mock Task 2 binary apis hooks（数据源与增删请求）
jest.mock('../../../../../../../../agent-chat/src/apis/binary', () => ({
  useBinaryPreferenceQuery: () => [
    { data: { data: { customTools: mockCustomTools, toolStates: {} } } },
    mockRefresh,
    jest.fn(),
  ],
  useCustomToolAdd: () => [{}, mockAdd, jest.fn()],
  useCustomToolRemove: () => [{}, mockRemove, jest.fn()],
}));

// info 渲染辅助（I18nProvider 提供可见文案上下文）
function renderManager(onCustomToolsChanged?: () => void) {
  return render(
    <I18nProvider>
      <CustomToolManager onCustomToolsChanged={onCustomToolsChanged} />
    </I18nProvider>,
  );
}

describe('CustomToolManager 自定义工具管理', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCustomTools = [];
    // info 后端响应体为 { data: { data: {...} } }（axios 响应体两层 data），实现按 res.data.data.ok 判定成功
    mockAdd.mockResolvedValue({ data: { data: { ok: true } } });
    mockRemove.mockResolvedValue({ data: { data: { ok: true } } });
  });

  it('渲染自定义工具列表与行操作按钮', () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.2.3' }];
    renderManager();
    expect(screen.getByText('my-cli')).toBeInTheDocument();
    expect(screen.getByText(/npm:my-cli @ 1\.2\.3/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /编辑/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /删除/ })).toBeInTheDocument();
  });

  it('空列表渲染空态提示', () => {
    renderManager();
    expect(
      screen.getByText('暂无自定义工具，点击「添加自定义工具」创建'),
    ).toBeInTheDocument();
  });

  it('添加自定义工具成功后触发变更回调', async () => {
    const onChanged = jest.fn();
    renderManager(onChanged);
    // info 打开表单 → 填写工具名/工具标识 → 提交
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
      expect(onChanged).toHaveBeenCalled();
    });
  });

  it('编辑流程先 remove 后 add（顺序不可颠倒）', async () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli', requestedVersion: '1.2.3' }];
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /编辑/ }));
    // info 表单回显旧值
    expect(screen.getByLabelText('工具名')).toHaveValue('my-cli');
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'npm:new' } });
    // info 提交按钮「保存」为两汉字，antd 默认插入空格渲染为「保 存」
    fireEvent.click(screen.getByRole('button', { name: /^保\s*存$/ }));
    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith({ data: { name: 'my-cli' } });
      expect(mockAdd).toHaveBeenCalledWith({
        data: { name: 'my-cli', tool: 'npm:new', requestedVersion: '1.2.3' },
      });
      // info 核心契约：编辑必须先 remove 后 add，顺序不可颠倒
      expect(mockRemove.mock.invocationCallOrder[0]).toBeLessThan(
        mockAdd.mock.invocationCallOrder[0],
      );
      expect(mockRefresh).toHaveBeenCalled();
    });
  });

  it('删除需 confirm 确认后调用 remove 并刷新', async () => {
    const onChanged = jest.fn();
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli' }];
    renderManager(onChanged);
    fireEvent.click(screen.getByRole('button', { name: /删除/ }));
    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith({ data: { name: 'my-cli' } });
      expect(mockRefresh).toHaveBeenCalled();
      expect(onChanged).toHaveBeenCalled();
    });
  });

  it('非法工具名提交不调 add（message.error 提示）', async () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /添加自定义工具/ }));
    fireEvent.change(screen.getByLabelText('工具名'), { target: { value: 'my cli' } });
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'bar' } });
    fireEvent.click(screen.getByRole('button', { name: /^添\s*加$/ }));
    await waitFor(() => {
      expect(mockMessage.error).toHaveBeenCalledWith(
        '工具定义格式不正确，请检查工具名与工具标识',
      );
    });
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('重名提交不调 add（message.error 提示）', async () => {
    mockCustomTools = [{ name: 'my-cli', tool: 'npm:my-cli' }];
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: /添加自定义工具/ }));
    fireEvent.change(screen.getByLabelText('工具名'), { target: { value: 'my-cli' } });
    fireEvent.change(screen.getByLabelText('工具标识'), { target: { value: 'bar' } });
    fireEvent.click(screen.getByRole('button', { name: /^添\s*加$/ }));
    await waitFor(() => {
      expect(mockMessage.error).toHaveBeenCalledWith('已存在同名自定义工具，请更换名称');
    });
    expect(mockAdd).not.toHaveBeenCalled();
  });
});
