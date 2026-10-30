import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../i18n/I18nContext';
import { useSpeechPlayback } from '../../../hooks/useSpeechPlayback';
import { AssistantSpeakButton } from '../AssistantSpeakButton';

/** 朗读请求替身 */
const mockSpeak = jest.fn();
/** 停止请求替身 */
const mockStop = jest.fn();

jest.mock('../../../apis/voice', () => ({
  useSpeakVoice: () => [{}, mockSpeak],
  useStopVoice: () => [{}, mockStop],
}));

/** 播放态测试壳：固定单条消息 */
function Harness() {
  const { toggle, stateFor, failedKey } = useSpeechPlayback('thread-1');
  const key = 'm1';
  return (
    <AssistantSpeakButton
      state={stateFor(key)}
      failed={failedKey === key}
      onToggle={() => void toggle(key, '**你好** 世界')}
    />
  );
}

/** 渲染测试壳 */
function renderHarness() {
  return render(
    <I18nProvider>
      <Harness />
    </I18nProvider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStop.mockResolvedValue({ data: { ok: true } });
});

describe('AssistantSpeakButton 状态流转', () => {
  it('点击朗读：请求中 loading，成功后切换为停止朗读', async () => {
    let resolveSpeak: (value: unknown) => void = () => undefined;
    mockSpeak.mockReturnValue(
      new Promise((resolve) => {
        resolveSpeak = resolve;
      })
    );
    renderHarness();

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByText('朗读中…')).not.toBeNull();
    expect(screen.getByRole('button')).toBeDisabled();
    // info Markdown 语法在提交请求前被剥离
    expect(mockSpeak).toHaveBeenCalledWith({ data: { text: '你好 世界' } });

    resolveSpeak({ data: { ok: true } });

    await waitFor(() => expect(screen.getByText('停止朗读')).not.toBeNull());
    expect(screen.getByRole('button')).not.toBeDisabled();
  });

  it('播放中再次点击：调用停止并复位为朗读', async () => {
    mockSpeak.mockResolvedValue({ data: { ok: true } });
    renderHarness();

    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByText('停止朗读')).not.toBeNull());

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(screen.getByText('朗读这条回复')).not.toBeNull());
    expect(mockStop).toHaveBeenCalledTimes(1);
  });

  it('请求失败时展示失败提示', async () => {
    mockSpeak.mockResolvedValue({ data: { ok: false, error: 'empty-text' } });
    renderHarness();

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('title')).toBe('朗读失败，请重试')
    );
  });

  it('卸载时调用停止，避免串音', async () => {
    mockSpeak.mockResolvedValue({ data: { ok: true } });
    const view = renderHarness();

    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByText('停止朗读')).not.toBeNull());

    view.unmount();

    expect(mockStop).toHaveBeenCalled();
  });
});
