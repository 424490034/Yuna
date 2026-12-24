/**
 * MCP 自主安装设置卡测试
 * 覆盖：加载回显、默认关闭、保存归一与刷新、保存失败提示、保存期间禁用
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsMcpAutonomyCard } from '../../../../../../../agent-chat/src/components/settings/SettingsMcpAutonomyCard';

/** 渲染进程 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 宿主设置回包 */
type SettingsResult = {
  ok?: boolean;
  error?: string;
  settings?: unknown;
};

/** 构造 shell 替身：按 channel 分发到测试处理器 */
function makeShell(
  handler: (channel: string, args: unknown[]) => Promise<unknown>,
): { shell: Shell; invoke: jest.Mock } {
  const invoke = jest.fn((channel: string, ...args: unknown[]) => handler(channel, args));
  return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染卡片 */
function renderCard(shell: Shell): void {
  render(
    <I18nProvider>
      <SettingsMcpAutonomyCard shell={shell} />
    </I18nProvider>,
  );
}

describe('SettingsMcpAutonomyCard', () => {
  it('加载真实设置并回显，默认关闭时开关未勾选', async () => {
    const { shell } = makeShell(async (channel) => {
      if (channel === 'mcp:getBuiltinSettings') {
        const result: SettingsResult = {
          ok: true,
          settings: {
            enabled: false,
            whitelist: { packages: ['@scope/pkg@1.2.3'], urls: [], commands: [] },
          },
        };
        return result;
      }
      return { ok: true };
    });
    renderCard(shell);

    const packages = screen.getByLabelText('免审批包名') as HTMLTextAreaElement;
    await waitFor(() => expect(packages.value).toBe('@scope/pkg@1.2.3'));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  });

  it('保存时对白名单 trim/dedupe 并回读刷新状态', async () => {
    let savedPayload: unknown = null;
    const { shell, invoke } = makeShell(async (channel, args) => {
      if (channel === 'mcp:setBuiltinSettings') {
        savedPayload = args[0];
        return { ok: true, settings: args[0] };
      }
      if (channel === 'mcp:getBuiltinSettings') {
        return {
          ok: true,
          settings:
            savedPayload ?? {
              enabled: false,
              whitelist: { packages: [], urls: [], commands: [] },
            },
        };
      }
      return { ok: true };
    });
    renderCard(shell);

    const packages = screen.getByLabelText('免审批包名') as HTMLTextAreaElement;
    await waitFor(() => expect(packages.value).toBe(''));
    fireEvent.change(packages, { target: { value: ' foo \nfoo\n\n bar@1.0.0 ' } });
    fireEvent.click(screen.getByRole('button'));

    await waitFor(() =>
      expect(savedPayload).toEqual({
        enabled: false,
        whitelist: { packages: ['foo', 'bar@1.0.0'], urls: [], commands: [] },
      }),
    );
    // info 保存后应回读一次，表单展示归一后的最终值
    const calls = invoke.mock.calls as Array<[string, ...unknown[]]>;
    await waitFor(() =>
      expect(calls.filter(([channel]) => channel === 'mcp:getBuiltinSettings')).toHaveLength(2),
    );
    await waitFor(() => expect(packages.value).toBe('foo\nbar@1.0.0'));
  });

  it('保存失败时展示错误提示', async () => {
    const { shell } = makeShell(async (channel) => {
      if (channel === 'mcp:getBuiltinSettings') {
        return {
          ok: true,
          settings: { enabled: false, whitelist: { packages: [], urls: [], commands: [] } },
        };
      }
      return { ok: false, error: 'boom' };
    });
    renderCard(shell);

    await waitFor(() => expect(screen.getByLabelText('免审批包名')).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('boom'));
  });

  it('保存进行中按钮禁用并显示保存中，完成后恢复', async () => {
    let resolveSave: (value: unknown) => void = () => undefined;
    const pending = new Promise<unknown>((resolve) => {
      resolveSave = resolve;
    });
    const { shell } = makeShell(async (channel) => {
      if (channel === 'mcp:getBuiltinSettings') {
        return {
          ok: true,
          settings: { enabled: false, whitelist: { packages: [], urls: [], commands: [] } },
        };
      }
      return pending;
    });
    renderCard(shell);

    await waitFor(() => expect(screen.getByLabelText('免审批包名')).not.toBeDisabled());
    const saveButton = screen.getByRole('button');
    fireEvent.click(saveButton);

    await waitFor(() => expect(saveButton).toBeDisabled());
    expect(saveButton).toHaveTextContent('保存中');
    resolveSave({ ok: true });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
  });
});
