/**
 * 等待窗口设置卡测试：回显持久化值、写入根域、非法值归一、保存期间 loading。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsWaitWindowCard } from '../../../../../../../agent-chat/src/components/settings/SettingsWaitWindowCard';

/** 渲染进程 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造 settings:get/set 替身 */
function makeShell(options: {
  initial?: unknown;
  setResult?: () => Promise<unknown>;
} = {}): { shell: Shell; invoke: jest.Mock } {
  const invoke = jest.fn((channel: string) => {
    if (channel === 'settings:get') {
      return Promise.resolve({ wait: { windowMs: options.initial } });
    }
    return options.setResult ? options.setResult() : Promise.resolve({ ok: true });
  });
  return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染卡片 */
function renderCard(shell: Shell): void {
  render(
    <I18nProvider>
      <SettingsWaitWindowCard shell={shell} />
    </I18nProvider>,
  );
}

describe('SettingsWaitWindowCard', () => {
  it('回显已持久化的窗口并写入根域 wait.windowMs', async () => {
    const { shell, invoke } = makeShell({ initial: 120_000 });
    renderCard(shell);

    const input = screen.getByLabelText('窗口上限（毫秒）') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('120000'));

    fireEvent.change(input, { target: { value: '90000' } });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('settings:set', { wait: { windowMs: 90_000 } }),
    );
  });

  it('非法输入保存时归一为 0', async () => {
    const { shell, invoke } = makeShell({ initial: 60_000 });
    renderCard(shell);

    const input = screen.getByLabelText('窗口上限（毫秒）') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('60000'));

    fireEvent.change(input, { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('settings:set', { wait: { windowMs: 0 } }),
    );
  });

  it('保存期间按钮进入 loading 且禁用，完成后恢复', async () => {
    let resolveSave: (value: unknown) => void = () => undefined;
    const pending = new Promise<unknown>((resolve) => {
      resolveSave = resolve;
    });
    const { shell } = makeShell({ initial: 30_000, setResult: () => pending });
    renderCard(shell);

    const input = screen.getByLabelText('窗口上限（毫秒）') as HTMLInputElement;
    await waitFor(() => expect(input.value).toBe('30000'));

    fireEvent.change(input, { target: { value: '45000' } });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => expect(screen.getByRole('button', { name: /保\s*存/ })).toHaveClass('ant-btn-loading'));
    resolveSave({ ok: true });
    await waitFor(() => expect(screen.getByRole('button', { name: /保\s*存/ })).not.toHaveClass('ant-btn-loading'));
  });
});
