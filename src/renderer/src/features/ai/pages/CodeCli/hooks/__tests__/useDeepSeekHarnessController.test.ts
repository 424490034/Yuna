// info DeepSeek Harness（DSH）渲染层控制器的启停/轮询/打开浏览器测试

import { act, renderHook } from '@testing-library/react';
import { message } from 'antd';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CodeCli,
  isApiGatewayProviderId,
} from '../../../../../../../../shared/types/codeCli';
import type { CliProviderConfig } from '../../../../../../../../shared/types/codeCli';
import { useDeepSeekHarnessController } from '../useDeepSeekHarnessController';

// info mock useRequest 系列 hook：runner 由每个用例定制
const mockStart = jest.fn();
const mockStop = jest.fn();
const mockGetStatus = jest.fn();
const mockOpenExternal = jest.fn();

jest.mock('../../../../../../apis/aiRuntime/codeCli', () => ({
  useStartDeepSeekHarness: () => [{ data: undefined }, mockStart],
  useStopDeepSeekHarness: () => [{ data: undefined }, mockStop],
  useGetDeepSeekHarnessStatus: () => [{ data: undefined }, mockGetStatus],
  useOpenExternal: () => [{ data: undefined }, mockOpenExternal],
}));

function renderController(providerId: string | null = 'anthropic', config?: Partial<CliProviderConfig>) {
  return renderHook(() =>
    useDeepSeekHarnessController({
      selectedCliTool: CodeCli.DEEPSEEK_HARNESS,
      currentProviderId: providerId,
      currentProviderConfig: {
        modelId: 'anthropic::claude-sonnet',
        config: { agentPreset: 'ptc', permissionMode: 'read-only' },
        ...config,
      },
    }),
  );
}

describe('useDeepSeekHarnessController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认：状态查询回 stopped，其它 runner 成功返回
    mockGetStatus.mockResolvedValue({ data: { data: { status: 'stopped' } } });
    mockStart.mockResolvedValue({ data: { data: { success: true, url: 'http://127.0.0.1:43123' } } });
    mockStop.mockResolvedValue({ data: { data: { ok: true } } });
    mockOpenExternal.mockResolvedValue({ data: { data: { success: true } } });
    jest.spyOn(message, 'error').mockImplementation((() => {}) as unknown as typeof message.error);
    jest.spyOn(message, 'info').mockImplementation((() => {}) as unknown as typeof message.info);
    jest.spyOn(message, 'success').mockImplementation((() => {}) as unknown as typeof message.success);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('direct 模式启动并打开系统浏览器，传入 agentPreset/permissionMode', async () => {
    const { result } = renderController();
    await act(async () => {
      await result.current.onLaunch();
    });

    expect(mockStart).toHaveBeenCalledWith({
      data: {
        mode: 'direct',
        uniqueModelId: 'anthropic::claude-sonnet',
        agentPreset: 'ptc',
        permissionMode: 'read-only',
      },
    });
    expect(mockOpenExternal).toHaveBeenCalledWith({ data: { url: 'http://127.0.0.1:43123' } });
    expect(result.current.running).toBe(true);
  });

  it('网关虚拟 provider 使用 gateway 模式', async () => {
    expect(isApiGatewayProviderId(CLI_API_GATEWAY_PROVIDER_ID)).toBe(true);
    const { result } = renderController(CLI_API_GATEWAY_PROVIDER_ID);
    await act(async () => {
      await result.current.onLaunch();
    });

    expect(mockStart).toHaveBeenCalledWith({
      data: {
        mode: 'gateway',
        uniqueModelId: 'anthropic::claude-sonnet',
        agentPreset: 'ptc',
        permissionMode: 'read-only',
      },
    });
  });

  it('旧配置无 DSH 设置时回退默认 inherit / workspace-write', async () => {
    const { result } = renderController('anthropic', { config: undefined });
    await act(async () => {
      await result.current.onLaunch();
    });

    expect(mockStart).toHaveBeenCalledWith({
      data: {
        mode: 'direct',
        uniqueModelId: 'anthropic::claude-sonnet',
        agentPreset: 'inherit',
        permissionMode: 'workspace-write',
      },
    });
  });

  it('主进程拒绝启动时不打开浏览器并提示错误', async () => {
    mockStart.mockResolvedValue({ data: { data: { success: false, message: 'config collision' } } });
    const { result } = renderController();
    await act(async () => {
      await result.current.onLaunch();
    });

    expect(mockOpenExternal).not.toHaveBeenCalled();
    expect(message.error).toHaveBeenCalledWith('config collision');
    expect(result.current.running).toBe(false);
  });

  it('订阅 running 状态广播、打开已知 Web UI 并停止', async () => {
    // info 注入 electron 壳并捕获状态广播监听器（订阅模型取代轮询）
    const mockOn = jest.fn();
    let capturedListener: ((payload: unknown) => void) | undefined;
    mockOn.mockImplementation((_channel: unknown, listener: (payload: unknown) => void) => {
      capturedListener = listener;
      return () => undefined;
    });
    window.electron = { ipcRenderer: { on: mockOn } } as unknown as typeof window.electron;

    const { result } = renderController();
    // info 主进程广播运行态（含 Web UI 地址）
    await act(async () => {
      capturedListener?.({
        tool: 'deepseek-harness',
        state: { status: 'running', url: 'http://127.0.0.1:45231' },
      });
    });
    expect(result.current.running).toBe(true);

    await act(async () => {
      await result.current.onOpenWebUi();
    });
    expect(mockOpenExternal).toHaveBeenCalledWith({ data: { url: 'http://127.0.0.1:45231' } });

    await act(async () => {
      await result.current.onStop();
    });
    expect(mockStop).toHaveBeenCalled();
    expect(result.current.running).toBe(false);

    window.electron = undefined;
  });

  it('广播其他工具的状态不影响当前控制器', async () => {
    const mockOn = jest.fn();
    let capturedListener: ((payload: unknown) => void) | undefined;
    mockOn.mockImplementation((_channel: unknown, listener: (payload: unknown) => void) => {
      capturedListener = listener;
      return () => undefined;
    });
    window.electron = { ipcRenderer: { on: mockOn } } as unknown as typeof window.electron;

    const { result } = renderController();
    await act(async () => {
      capturedListener?.({
        tool: 'hermes-dashboard',
        state: { status: 'running', url: 'http://127.0.0.1:1' },
      });
    });
    // info 非目标工具的广播被过滤，控制器保持未运行
    expect(result.current.running).toBe(false);

    window.electron = undefined;
  });
});