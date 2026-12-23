/**
 * 「生效配置」区块测试：stt/tts 模式单选、在线表单渲染、debounce 落盘、测试连接接线。
 * shell 以替身注入；useRequest 打桩避免 axios-hooks 副作用。
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import type { YunaShellAPI } from '../../../../../../../../agent-chat/src/types/yunaShell';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { DiscussionVoiceSection } from '../../../../../../../../agent-chat/src/components/settings/external/DiscussionVoiceSection';

/** useRequest 替身返回的 fetch 函数 */
const mockedFetch = jest.fn();

/** useRequest 替身当前上报的 loading 态（测试可动态切换） */
let stubLoading = false;

/** 拦截 useRequest：返回可动态控制的 loading 元组 */
jest.mock('../../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
  useRequest: jest.fn(() => [{ loading: stubLoading }, mockedFetch, jest.fn()]),
}));

import { useRequest } from '../../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest';

/** useRequest 替身（jest.mocked 包装） */
const mockedUseRequest = jest.mocked(useRequest);

/** 构造 shell 替身：记录 settings:set 调用并回放指定快照 */
function makeShell(snapshot?: Record<string, unknown>): YunaShellAPI & {
  invoke: ReturnType<typeof jest.fn>;
} {
  const invoke = jest.fn((channel: string) => {
    if (channel === 'settings:get') {
      return Promise.resolve(snapshot);
    }
    return Promise.resolve(undefined);
  });
  return { invoke } as unknown as YunaShellAPI & { invoke: ReturnType<typeof jest.fn> };
}

/** 渲染用的最小包装（rerender 需要可复用元素） */
const ui = (kind: 'stt' | 'tts', shell: YunaShellAPI | null) => (
  <I18nProvider>
    <DiscussionVoiceSection kind={kind} shell={shell} />
  </I18nProvider>
);

/** 渲染区块（flush settings:get 的 promise，避免 act 告警） */
async function renderSection(
  kind: 'stt' | 'tts',
  shell: YunaShellAPI | null,
) {
  const view = render(ui(kind, shell));
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

describe('DiscussionVoiceSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUseRequest.mockClear();
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue({ data: { ok: true, text: 'ok' } });
    stubLoading = false;
  });

  it('stt 默认渲染本地模式且无在线表单', async () => {
    await renderSection('stt', makeShell());
    expect(screen.getByText('生效配置')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '本地模型' })).toBeChecked();
    expect(screen.queryByLabelText('接口协议')).not.toBeInTheDocument();
    expect(screen.queryByText('Base URL')).not.toBeInTheDocument();
    expect(screen.getByText(/本地模式沿用/)).toBeInTheDocument();
  });

  it('stt 切在线后出现协议下拉与在线字段', async () => {
    await renderSection('stt', makeShell());
    fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
    expect(screen.getByLabelText('接口协议')).toBeInTheDocument();
    // info 协议下拉含 openai/funasr 两 option
    const protocolSelect = screen.getByLabelText('接口协议') as HTMLSelectElement;
    const optionValues = Array.from(protocolSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(expect.arrayContaining(['openai', 'funasr']));
    expect(screen.getByLabelText('Base URL')).toBeInTheDocument();
    expect(screen.getByLabelText('API Key')).toBeInTheDocument();
    expect(screen.getByLabelText('模型名')).toBeInTheDocument();
    expect(screen.getByLabelText('识别语言')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '测试连接' })).toBeInTheDocument();
  });

  it('tts 渲染三选项，选在线出现语速输入', async () => {
    await renderSection('tts', makeShell());
    expect(screen.getByRole('radio', { name: '系统引擎' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '本地模型' })).toBeInTheDocument();
    expect(screen.queryByLabelText('语速')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
    expect(screen.getByLabelText('语速')).toBeInTheDocument();
    expect(screen.getByLabelText('音色')).toBeInTheDocument();
    expect(screen.queryByLabelText('接口协议')).not.toBeInTheDocument();
  });

  it('shell 为 null 时字段可编辑不报错', async () => {
    await renderSection('stt', null);
    fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
    expect(screen.getByLabelText('Base URL')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'http://x' } });
    expect((screen.getByLabelText('Base URL') as HTMLInputElement).value).toBe('http://x');
  });

  it('修改字段后 400ms 触发 settings:set 且只写本区块单域 patch', async () => {
    jest.useFakeTimers();
    try {
      const shell = makeShell();
      await renderSection('stt', shell);
      fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
      expect(shell.invoke).not.toHaveBeenCalledWith(
        'settings:set',
        expect.objectContaining({ discussionVoice: expect.anything() }),
      );
      act(() => {
        jest.advanceTimersByTime(400);
      });
      expect(shell.invoke).toHaveBeenCalledWith(
        'settings:set',
        expect.objectContaining({ discussionVoice: expect.anything() }),
      );
      // info 单域 patch：payload 只含 stt（不含 tts），mode 已更新；另一域由 settingsRpc 二级合并保留
      const setCalls = shell.invoke.mock.calls.filter(
        (call) => call[0] === 'settings:set',
      );
      const payload = (setCalls[0]?.[1] as { discussionVoice: Record<string, unknown> })
        ?.discussionVoice;
      expect(payload).toBeDefined();
      expect(Object.keys(payload)).toEqual(['stt']);
      expect((payload.stt as { mode?: string }).mode).toBe('online');
    } finally {
      jest.useRealTimers();
    }
  });

  it('tts 区块编辑只写 tts 单域（不覆盖 stt 域）', async () => {
    jest.useFakeTimers();
    try {
      const shell = makeShell();
      await renderSection('tts', shell);
      fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
      act(() => {
        jest.advanceTimersByTime(400);
      });
      const setCalls = shell.invoke.mock.calls.filter(
        (call) => call[0] === 'settings:set',
      );
      const payload = (setCalls[0]?.[1] as { discussionVoice: Record<string, unknown> })
        ?.discussionVoice;
      expect(payload).toBeDefined();
      expect(Object.keys(payload)).toEqual(['tts']);
      expect((payload.tts as { mode?: string }).mode).toBe('online');
    } finally {
      jest.useRealTimers();
    }
  });

  it('在线模式点测试连接进入 loading 并发起 RPC', async () => {
    // info 让 fetch 挂起，验证按钮 loading 态
    let resolveFetch: (value: unknown) => void = () => undefined;
    mockedFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const shell = makeShell();
    const view = await renderSection('stt', shell);
    fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(mockedFetch).toHaveBeenCalledTimes(1));
    // info 模拟 useRequest loading 态翻转并 rerender，按钮应禁用
    stubLoading = true;
    await act(async () => {
      view.rerender(ui('stt', shell));
    });
    expect(screen.getByRole('button', { name: /测试连接/ })).toBeDisabled();
    stubLoading = false;
    act(() => {
      resolveFetch({ data: { ok: true, text: 'hello' } });
    });
    await act(async () => {
      view.rerender(ui('stt', shell));
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: '测试连接' })).toBeEnabled();
    expect(screen.getByText('hello')).toBeInTheDocument();
  });

  it('语速键入小数点中间态不被打掉，失焦后归一落盘', async () => {
    jest.useFakeTimers();
    try {
      const shell = makeShell();
      await renderSection('tts', shell);
      fireEvent.click(screen.getByRole('radio', { name: '在线模型' }));
      const speedInput = screen.getByLabelText('语速') as HTMLInputElement;
      expect(speedInput.value).toBe('1');
      // info jsdom 对 number input 的 value setter 会净化 "1." 为空串（浏览器键入场景不会），
      // 故在实例上覆写 value 属性，绕开净化以模拟真实键入的中间态草稿
      let instanceValue = '1';
      Object.defineProperty(speedInput, 'value', {
        configurable: true,
        get: () => instanceValue,
        set: (next: string) => {
          instanceValue = next;
        },
      });
      const typeSpeedValue = (raw: string) => {
        speedInput.value = raw;
        speedInput.dispatchEvent(new Event('input', { bubbles: true }));
      };
      act(() => {
        typeSpeedValue('1.');
      });
      // info 编辑期中间态 "1." 原样保留，未被打掉、未提前钳制
      expect(speedInput.value).toBe('1.');
      act(() => {
        typeSpeedValue('1.2');
      });
      expect(speedInput.value).toBe('1.2');
      // info 失焦触发归一化：值在合法区间则原样落盘
      fireEvent.blur(speedInput);
      expect(speedInput.value).toBe('1.2');
      act(() => {
        jest.advanceTimersByTime(400);
      });
      const readLastSpeed = () => {
        const setCalls = shell.invoke.mock.calls.filter((call) => call[0] === 'settings:set');
        const last = setCalls[setCalls.length - 1]?.[1] as
          | { discussionVoice: { tts: { speed: number } } }
          | undefined;
        return last?.discussionVoice.tts.speed;
      };
      expect(readLastSpeed()).toBe(1.2);
      // info 键入超界值 "5."，失焦后钳制为 2 并落盘
      act(() => {
        typeSpeedValue('5.');
      });
      expect(speedInput.value).toBe('5.');
      fireEvent.blur(speedInput);
      expect(speedInput.value).toBe('2');
      act(() => {
        jest.advanceTimersByTime(400);
      });
      expect(readLastSpeed()).toBe(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
