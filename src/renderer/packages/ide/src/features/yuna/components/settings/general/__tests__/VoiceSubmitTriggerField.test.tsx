/**
 * 提交策略字段测试：回显持久化值、写入 stt.submitTrigger、保存失败回滚并提示。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { VoiceSubmitTriggerField } from '../../../../../../../../agent-chat/src/components/settings/general/VoiceSubmitTriggerField';

/** 渲染进程 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造 settings:get/set 替身 */
function makeShell(options: { initial?: unknown; setRejects?: boolean }): {
  shell: Shell;
  invoke: jest.Mock;
} {
  const invoke = jest.fn((channel: string) => {
    if (channel === 'settings:get') {
      return Promise.resolve({ stt: { submitTrigger: options.initial } });
    }
    return options.setRejects
      ? Promise.reject(new Error('save failed'))
      : Promise.resolve({ ok: true });
  });
  return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染字段 */
function renderField(shell: Shell): void {
  render(
    <I18nProvider>
      <VoiceSubmitTriggerField shell={shell} />
    </I18nProvider>,
  );
}

describe('VoiceSubmitTriggerField', () => {
  it('回显持久化策略并写入 stt.submitTrigger', async () => {
    const { shell, invoke } = makeShell({ initial: 'say-submit' });
    renderField(shell);

    const trigger = screen.getByRole('button', { name: '提交策略' });
    await waitFor(() => expect(trigger).toHaveTextContent('说完「提交」自动发送'));

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: '仅填入草稿' }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('settings:set', { stt: { submitTrigger: 'never' } }),
    );
    expect(trigger).toHaveTextContent('仅填入草稿');
  });

  it('非法持久化值回落到默认策略', async () => {
    const { shell } = makeShell({ initial: 'always' });
    renderField(shell);

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '提交策略' })).toHaveTextContent(
        '两个词以上自动发送',
      ),
    );
  });

  it('保存失败时回滚并提示', async () => {
    const { shell } = makeShell({ initial: 'release', setRejects: true });
    renderField(shell);

    const trigger = screen.getByRole('button', { name: '提交策略' });
    await waitFor(() => expect(trigger).toHaveTextContent('两个词以上自动发送'));

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: '仅填入草稿' }));

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('保存失败');
    expect(trigger).toHaveTextContent('两个词以上自动发送');
  });
});
