/**
 * 七期设置 Hook 测试：加载兼容、脏状态、重置、保存成功与失败。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { NodeIPCServerUrl } from '../../consts/request';
import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  PHASE7_DOWNLOADS_BOUNDS,
} from '../../../../shared/ide/capabilityPhase7Settings';
import {
  PHASE7_SETTINGS_DEFAULT_VALUES,
} from '../../services/phase7SettingsModel';

/** useRequest 替身 */
const mockUseRequest = jest.fn();

/** 请求执行替身 */
const mockExecute = jest.fn();

jest.mock('../useRequest', () => ({
  useRequest: (...args: unknown[]) => mockUseRequest(...args),
}));

import { usePhase7Settings } from '../usePhase7Settings';

/** 构造请求执行结果 */
function executeResult(data: unknown): { data: unknown } {
  return { data };
}

describe('usePhase7Settings', () => {
  beforeEach(() => {
    mockExecute.mockReset();
    mockUseRequest.mockReset();
    mockUseRequest.mockImplementation(() => [
      { loading: false, error: undefined },
      mockExecute,
      jest.fn(),
    ]);
    mockExecute.mockResolvedValue(executeResult({ ok: true, settings: null }));
  });

  it('使用既有设置接口并在缺少 phase7 分区时回落默认值', async () => {
    mockExecute.mockResolvedValue(
      executeResult({
        ok: true,
        settings: { capabilities: { browserEngine: 'builtin' } },
      }),
    );

    const { result } = renderHook(() =>
      usePhase7Settings({ auto: true }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockUseRequest).toHaveBeenCalledWith(
      { url: NodeIPCServerUrl.IdeSettingsRpc, method: 'post' },
      { manual: true },
    );
    expect(mockExecute).toHaveBeenCalledWith({ data: { action: 'get' } });
    expect(result.current.values).toEqual(PHASE7_SETTINGS_DEFAULT_VALUES);
    expect(result.current.dirty).toBe(false);
    expect(result.current.loadError).toBeNull();
  });

  it('加载已存 phase7 分区并生成基线', async () => {
    mockExecute.mockResolvedValue(
      executeResult({
        ok: true,
        settings: {
          capabilities: {
            phase7: { eval: { enabled: true, maxCells: 42 } },
          },
        },
      }),
    );

    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );

    await act(async () => {
      await result.current.load();
    });

    expect(result.current.values['eval.enabled']).toBe(true);
    expect(result.current.values['eval.maxCells']).toBe(42);
    expect(result.current.values['eval.language']).toBe('js');
    expect(result.current.dirty).toBe(false);
  });

  it('修改字段标记脏状态，重置恢复基线', async () => {
    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );

    act(() => {
      result.current.setValue('eval.enabled', true);
    });

    expect(result.current.dirty).toBe(true);
    expect(result.current.values['eval.enabled']).toBe(true);

    act(() => {
      result.current.reset();
    });

    expect(result.current.dirty).toBe(false);
    expect(result.current.values['eval.enabled']).toBe(false);
  });

  it('重置为默认值在已存非默认基线时保持脏状态', async () => {
    mockExecute.mockResolvedValue(
      executeResult({
        ok: true,
        settings: { capabilities: { phase7: { eval: { enabled: true } } } },
      }),
    );

    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );
    await act(async () => {
      await result.current.load();
    });

    act(() => {
      result.current.resetToDefaults();
    });

    expect(result.current.values['eval.enabled']).toBe(false);
    expect(result.current.dirty).toBe(true);
  });

  it('保存成功后写入归一化值并清除脏状态', async () => {
    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );

    await act(async () => {
      result.current.setValue('downloads.concurrency', 4);
    });
    mockExecute.mockResolvedValue(executeResult({ ok: true }));

    let saveResult: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      saveResult = await result.current.save();
    });

    expect(mockExecute).toHaveBeenLastCalledWith({
      data: {
        action: 'set',
        settings: {
          capabilities: {
            phase7: {
              ...DEFAULT_PHASE7_CAPABILITY_SETTINGS,
              downloads: {
                ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.downloads,
                concurrency: 4,
              },
            },
          },
        },
      },
    });
    expect(saveResult?.ok).toBe(true);
    expect(result.current.dirty).toBe(false);
    expect(result.current.lastSaveSucceeded).toBe(true);
    expect(result.current.saveError).toBeNull();
  });

  it('服务端拒绝保存时保留脏状态并暴露错误', async () => {
    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );

    act(() => {
      result.current.setValue('eval.enabled', true);
    });
    mockExecute.mockResolvedValue(
      executeResult({ ok: false, error: 'invalid-settings' }),
    );

    let saveResult: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      saveResult = await result.current.save();
    });

    expect(saveResult?.ok).toBe(false);
    expect(result.current.saveError).toBe('invalid-settings');
    expect(result.current.dirty).toBe(true);
    expect(result.current.lastSaveSucceeded).toBe(false);
  });

  it('传输异常归一化为保存失败', async () => {
    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );
    mockExecute.mockRejectedValue(new Error('socket closed'));

    await act(async () => {
      await result.current.save();
    });

    expect(result.current.saveError).toBe('socket closed');
    expect(result.current.lastSaveSucceeded).toBe(false);
  });

  it('校验失败时阻止保存请求', async () => {
    const { result } = renderHook(() =>
      usePhase7Settings({ auto: false }),
    );

    act(() => {
      result.current.setValue(
        'downloads.concurrency',
        PHASE7_DOWNLOADS_BOUNDS.concurrency.max + 1,
      );
    });

    expect(result.current.errors['downloads.concurrency']).toBe('不能大于 16');

    let saveResult: Awaited<ReturnType<typeof result.current.save>> | undefined;
    await act(async () => {
      saveResult = await result.current.save();
    });

    expect(saveResult?.ok).toBe(false);
    expect(result.current.saveError).toBe('存在未通过校验的设置');
    expect(mockExecute).not.toHaveBeenCalled();
  });
});
