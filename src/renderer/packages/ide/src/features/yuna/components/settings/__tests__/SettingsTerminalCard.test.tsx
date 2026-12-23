/** 终端设置卡：读取当前档位展示，切换档位即写回主进程（0 = 关闭空闲回收） */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { SettingsTerminalCard } from '../../../../../../../agent-chat/src/components/settings/SettingsTerminalCard';

/** 终端设置桩：读取返回 30 分钟，写入回显归一后的值 */
function makeShell() {
	const invoke = jest.fn(async (channel: string, payload?: unknown) => {
		if (channel === 'settings:terminalGet') {
			return { ok: true, terminal: { idleReapMinutes: 30 } };
		}
		if (channel === 'settings:terminalSet') {
			const next = (payload as { terminal?: { idleReapMinutes?: number } })?.terminal?.idleReapMinutes ?? 10;
			return { ok: true, terminal: { idleReapMinutes: next } };
		}
		return { ok: true };
	});
	return { invoke, subscribeChat: jest.fn(() => () => {}) };
}

/** 渲染卡片并挂上 shell 通道 */
function renderCard() {
	const shell = makeShell();
	(window as Window & { yunaShell?: unknown }).yunaShell = shell;
	return render(
		<I18nProvider>
			<SettingsTerminalCard />
		</I18nProvider>,
	);
}

afterEach(() => {
	delete (window as Window & { yunaShell?: unknown }).yunaShell;
	jest.clearAllMocks();
});

it('挂载时读取设置并展示当前空闲回收档位', async () => {
	const shell = makeShell();
	(window as Window & { yunaShell?: unknown }).yunaShell = shell;
	render(
		<I18nProvider>
			<SettingsTerminalCard />
		</I18nProvider>,
	);
	await waitFor(() => expect(screen.getByRole('button', { name: '空闲回收时长' })).toHaveTextContent('30 分钟'));
	expect(shell.invoke).toHaveBeenCalledWith('settings:terminalGet', {});
});

it('切换到「关闭」档时写回 0 并更新展示', async () => {
	const shell = makeShell();
	(window as Window & { yunaShell?: unknown }).yunaShell = shell;
	render(
		<I18nProvider>
			<SettingsTerminalCard />
		</I18nProvider>,
	);
	const trigger = screen.getByRole('button', { name: '空闲回收时长' });
	await waitFor(() => expect(trigger).toHaveTextContent('30 分钟'));

	fireEvent.click(trigger);
	fireEvent.click(screen.getByRole('option', { name: '关闭（仅窗口销毁时回收）' }));

	expect(shell.invoke).toHaveBeenCalledWith('settings:terminalSet', { terminal: { idleReapMinutes: 0 } });
	await waitFor(() => expect(trigger).toHaveTextContent('关闭（仅窗口销毁时回收）'));
});

it('卡片渲染标题与说明文案', async () => {
	renderCard();
	expect(await screen.findByText('终端会话回收')).toBeInTheDocument();
	expect(screen.getByTestId('settings-terminal-card')).toBeInTheDocument();
});
