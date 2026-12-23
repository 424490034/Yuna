import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { useSpeechPlayback } from '../../../../../../../agent-chat/src/hooks/useSpeechPlayback';
import { AssistantSpeakButton } from '../../../../../../../agent-chat/src/components/panel/AssistantSpeakButton';

/** 朗读请求替身 */
const mockSpeak = jest.fn();
/** 停止请求替身 */
const mockStop = jest.fn();

jest.mock('../../../../../../../agent-chat/src/apis/voice', () => ({
  useSpeakVoice: () => [{}, mockSpeak],
  useStopVoice: () => [{}, mockStop],
}));

/** 播放态测试壳 */
function Harness({ content = '**你好** 世界' }: { content?: string }) {
  const { toggle, stateFor, failedKey } = useSpeechPlayback('thread-1');
  const key = 'm1';
  return (
    <AssistantSpeakButton
      state={stateFor(key)}
      failed={failedKey === key}
      onToggle={() => void toggle(key, content)}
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
  it('点击朗读：请求中 loading，成功后切换为停止图标', async () => {
    let resolveSpeak: (value: unknown) => void = () => undefined;
    mockSpeak.mockReturnValue(
      new Promise((resolve) => {
        resolveSpeak = resolve;
      })
    );
    renderHarness();

    fireEvent.click(screen.getByRole('button'));

    expect(screen.getByRole('button').getAttribute('aria-label')).toBe('朗读中…');
    expect(screen.getByRole('button')).toBeDisabled();
    // info Markdown 语法在提交请求前被剥离
    expect(mockSpeak).toHaveBeenCalledWith({ data: { text: '你好 世界' } });

    resolveSpeak({ data: { ok: true } });

    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('aria-label')).toBe('停止朗读')
    );
    expect(screen.getByRole('button')).not.toBeDisabled();
    // info 播放态图标切换为停止方块
    expect(screen.getByRole('button').querySelector('rect')).not.toBeNull();
  });

  it('结构化消息只朗读正文并清洗代码块与表格', async () => {
    mockSpeak.mockResolvedValue({ data: { ok: true } });
    const content = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '## 标题\n\n| A | B |\n| --- | --- |\n\n```ts\nconst a = 1;\n```\n结尾。' },
      ],
      reasoning: [{ text: '内部推理' }],
    });
    render(
      <I18nProvider>
        <Harness content={content} />
      </I18nProvider>
    );

    // info 朗读请求成功后异步复位 pending 态，需在 act 内等待微任务收敛
    await act(async () => {
      fireEvent.click(screen.getByRole('button'));
    });

    expect(mockSpeak).toHaveBeenCalledWith({ data: { text: '标题 A B 结尾。' } });
  });

  it('按钮为纯图标：无可见文案且保留无障碍属性', () => {
    const view = renderHarness();
    const button = screen.getByRole('button');

    expect(button.className).toContain('ref-speak-btn--icon');
    expect(button.getAttribute('title')).toBe('朗读这条回复');
    expect(button.textContent?.trim()).toBe('');
    expect(view.container.querySelector('.ref-speak-label')).toBeNull();
  });

  it('播放中再次点击：调用停止并复位为朗读', async () => {
    mockSpeak.mockResolvedValue({ data: { ok: true } });
    renderHarness();

    fireEvent.click(screen.getByRole('button'));
    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('aria-label')).toBe('停止朗读')
    );

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('aria-label')).toBe('朗读这条回复')
    );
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
    await waitFor(() =>
      expect(screen.getByRole('button').getAttribute('aria-label')).toBe('停止朗读')
    );

    // info 卸载清理异步停止播放，需在 act 内等待状态复位收敛
    await act(async () => {
      view.unmount();
      await Promise.resolve();
    });

    expect(mockStop).toHaveBeenCalled();
  });
});
