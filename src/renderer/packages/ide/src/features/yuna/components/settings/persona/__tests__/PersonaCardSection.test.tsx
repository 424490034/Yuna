/** 角色卡区：转为手动模式走非阻塞确认弹窗 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

/** antd 静态确认弹窗桩 */
const confirmMock = jest.fn();
jest.mock('antd', () => ({
	Modal: {
		confirm: (options: unknown) => confirmMock(options),
	},
}));

import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaCardSection } from '../PersonaCardSection';

/** 构造 shell 桩：返回卡片预览与转换成功 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaReadCard') {
			return {
				ok: true,
				preview: {
					summary: {
						name: '卡片角色',
						container: 'json',
						spec: 'chara_card_v2',
						tags: [],
						description: '简介',
						hasWorldBook: false,
						worldBookEntries: 0,
						greetingCount: 1,
					},
				},
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

it('转为手动模式走非阻塞确认弹窗并挂窗口容器', async () => {
	confirmMock.mockClear();
	const confirmSpy = jest.spyOn(window, 'confirm');
	const shell = makeShell();
	const onChanged = jest.fn();
	render(
		<I18nProvider>
			<PersonaCardSection shell={shell} personaId="p_card" onChanged={onChanged} />
		</I18nProvider>,
	);
	const convertButton = await screen.findByRole('button', { name: '转为手动模式' });
	fireEvent.click(convertButton);
	expect(confirmSpy).not.toHaveBeenCalled();
	expect(confirmMock).toHaveBeenCalledTimes(1);
	const options = confirmMock.mock.calls[0][0] as {
		getContainer?: unknown;
		onOk?: () => Promise<void>;
	};
	expect(typeof options.getContainer).toBe('function');
	expect(typeof options.onOk).toBe('function');
	await act(async () => {
		await options.onOk?.();
	});
	await waitFor(() => {
		expect(shell.invoke).toHaveBeenCalledWith('settings:agentPersonaConvertToManual', {
			id: 'p_card',
		});
	});
	expect(onChanged).toHaveBeenCalled();
	confirmSpy.mockRestore();
});
