// src/renderer/src/features/ai/pages/TraceSettings/components/CodeCli/hooks/__tests__/useCliToolInstall.test.ts
// info useCliToolInstall 按名委托契约测试（string 化：自定义工具名不依赖枚举）
// info 断言 install/upgrade/remove 对后端 hooks 的调用入参与 busy/错误状态变化
import { act, renderHook } from '@testing-library/react';
import { message } from 'antd';
import { useCliToolInstall } from '../useCliToolInstall';

// info 安装/升级/卸载后端 hooks 的 run 函数
const mockInstall = jest.fn();
const mockUpgrade = jest.fn();
const mockRemove = jest.fn();

jest.mock('../../../../../../../../apis/aiRuntime/codeCli', () => ({
  useInstallCodeCliTool: () => [{}, mockInstall, jest.fn()],
  useUpgradeCodeCliTool: () => [{}, mockUpgrade, jest.fn()],
  useRemoveCodeCliTool: () => [{}, mockRemove, jest.fn()],
}));

// info mock antd message（保留其余真实 antd，仅拦截 toast 断言）
jest.mock('antd', () => {
  const actual = jest.requireActual('antd');
  return {
    ...actual,
    message: {
      success: jest.fn(),
      error: jest.fn(),
    },
  };
});

describe('useCliToolInstall 按名委托契约（自定义工具名 my-cli）', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认成功响应体：axios 两层 data，实现按 res.data.data.ok 判定
    mockInstall.mockResolvedValue({ data: { data: { ok: true } } });
    mockUpgrade.mockResolvedValue({ data: { data: { ok: true } } });
    mockRemove.mockResolvedValue({ data: { data: { ok: true } } });
  });

  it('install 按名委托 + busy 集合增删 + 成功 toast', async () => {
    // info 挂起后端响应以观察操作期间的 busy 态
    let resolveInstall!: (value: unknown) => void;
    mockInstall.mockImplementation(
      () => new Promise((resolve) => { resolveInstall = resolve; }),
    );
    const { result } = renderHook(() => useCliToolInstall());
    // info 发起安装并挂起（act 内只 flush React 工作，响应未返回）
    await act(async () => {
      result.current.install('my-cli');
    });
    // info 操作挂起期间：busy 集合含 'my-cli'，installTool 已按名委托
    expect(result.current.installingTools.has('my-cli')).toBe(true);
    expect(mockInstall).toHaveBeenCalledWith({ data: { toolId: 'my-cli' } });
    // info 后端返回成功，解除挂起
    await act(async () => {
      resolveInstall({ data: { data: { ok: true } } });
    });
    // info 完成后：busy 集合清空 + 成功 toast
    expect(result.current.installingTools.has('my-cli')).toBe(false);
    expect(message.success).toHaveBeenCalledWith('安装成功');
  });

  it('upgrade 按名委托（带目标版本）', async () => {
    const { result } = renderHook(() => useCliToolInstall());
    await act(async () => {
      await result.current.upgrade('my-cli', '1.0.0');
    });
    expect(mockUpgrade).toHaveBeenCalledWith({
      data: { toolId: 'my-cli', targetVersion: '1.0.0' },
    });
    expect(message.success).toHaveBeenCalledWith('升级成功');
  });

  it('upgrade 无目标版本时按名委托（targetVersion 可选分支）', async () => {
    const { result } = renderHook(() => useCliToolInstall());
    await act(async () => {
      await result.current.upgrade('my-cli');
    });
    expect(mockUpgrade).toHaveBeenCalledWith({ data: { toolId: 'my-cli' } });
    expect(message.success).toHaveBeenCalledWith('升级成功');
  });

  it('remove 成功返回 true + 卸载 toast', async () => {
    const { result } = renderHook(() => useCliToolInstall());
    let removed = false;
    await act(async () => {
      removed = await result.current.remove('my-cli');
    });
    expect(mockRemove).toHaveBeenCalledWith({ data: { toolId: 'my-cli' } });
    expect(removed).toBe(true);
    expect(message.success).toHaveBeenCalledWith('卸载成功');
  });

  it('install ok=false 设置 installError（按工具归属）', async () => {
    mockInstall.mockResolvedValue({ data: { data: { ok: false, message: '安装失败原因' } } });
    const { result } = renderHook(() => useCliToolInstall());
    let caught: unknown;
    await act(async () => {
      try {
        await result.current.install('my-cli');
      } catch (error) {
        caught = error;
      }
    });
    expect(mockInstall).toHaveBeenCalledWith({ data: { toolId: 'my-cli' } });
    expect(caught).toBeInstanceOf(Error);
    expect(result.current.installError).toEqual({ toolId: 'my-cli', message: '安装失败原因' });
  });

  it('remove ok=false 返回 false + 卸载错误 toast', async () => {
    mockRemove.mockResolvedValue({ data: { data: { ok: false, message: '卸载失败原因' } } });
    const { result } = renderHook(() => useCliToolInstall());
    let removed = true;
    await act(async () => {
      removed = await result.current.remove('my-cli');
    });
    expect(removed).toBe(false);
    expect(message.error).toHaveBeenCalledWith('卸载失败原因');
  });
});
