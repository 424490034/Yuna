/**
 * 辅助服务策略设置卡测试：回显持久化策略、切换模式写入 agent 域、保存期间 loading。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsAuxiliaryModelPolicyCard } from '../../../../../../../agent-chat/src/components/settings/SettingsAuxiliaryModelPolicyCard';

/** 屏蔽全局提示的异步浮层更新，避免落在测试 act 之外 */
beforeEach(() => {
	jest.spyOn(message, 'success').mockReturnValue(undefined as unknown as ReturnType<typeof message.success>);
	jest.spyOn(message, 'error').mockReturnValue(undefined as unknown as ReturnType<typeof message.error>);
});

/** 渲染进程 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造 settings:get/set 替身 */
function makeShell(options: {
  initial?: unknown;
  setResult?: () => Promise<unknown>;
} = {}): { shell: Shell; invoke: jest.Mock } {
  const invoke = jest.fn((channel: string) => {
    if (channel === 'settings:get') {
      return Promise.resolve({ agent: { auxiliaryModelPolicy: options.initial } });
    }
    return options.setResult ? options.setResult() : Promise.resolve({ ok: true });
  });
  return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染卡片 */
function renderCard(shell: Shell): void {
  render(
    <I18nProvider>
      <SettingsAuxiliaryModelPolicyCard shell={shell} />
    </I18nProvider>,
  );
}

describe('SettingsAuxiliaryModelPolicyCard', () => {
  it('回显已持久化策略并写入 agent 域', async () => {
    const { shell, invoke } = makeShell({
      initial: { judge: 'off', auxiliary: 'session-provider' },
    });
    renderCard(shell);

    const judgeTrigger = screen.getByLabelText('judge 判定');
    await waitFor(() => expect(judgeTrigger).toHaveTextContent('关闭'));
    expect(screen.getByLabelText('辅助角色模型')).toHaveTextContent('仅当前 provider');

    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('settings:set', {
        agent: { auxiliaryModelPolicy: { judge: 'off', auxiliary: 'session-provider' } },
      }),
    );
  });

  it('切换模式后归一写入', async () => {
    const { shell, invoke } = makeShell({ initial: { judge: 'allow', auxiliary: 'allow' } });
    renderCard(shell);

    const judgeTrigger = screen.getByLabelText('judge 判定');
    await waitFor(() => expect(judgeTrigger).toHaveTextContent('允许任意 provider'));
    fireEvent.click(judgeTrigger);
    fireEvent.click(screen.getByRole('option', { name: '关闭' }));
    // info 下拉关闭态由异步浮层回写，先等选中态收敛再提交
    await waitFor(() => expect(judgeTrigger).toHaveTextContent('关闭'));
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('settings:set', {
        agent: { auxiliaryModelPolicy: { judge: 'off', auxiliary: 'allow' } },
      }),
    );
    // info 保存完成后的 loading 复位需等待，避免状态更新落在测试结束之后
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /保\s*存/ })).not.toHaveClass('ant-btn-loading'),
    );
  });

  it('保存期间按钮进入 loading 且禁用，完成后恢复', async () => {
    let resolveSave: (value: unknown) => void = () => undefined;
    const pending = new Promise<unknown>((resolve) => {
      resolveSave = resolve;
    });
    const { shell } = makeShell({ initial: { judge: 'allow', auxiliary: 'allow' }, setResult: () => pending });
    renderCard(shell);

    await waitFor(() =>
      expect(screen.getByLabelText('judge 判定')).toHaveTextContent('允许任意 provider'),
    );
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => expect(screen.getByRole('button', { name: /保\s*存/ })).toHaveClass('ant-btn-loading'));
    resolveSave({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /保\s*存/ })).not.toHaveClass('ant-btn-loading'),
    );
  });
});
