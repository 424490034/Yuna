/** 预设编辑卡：注入方式展示与改名后通知外层刷新 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaPresetCard } from '../../../../../../../../agent-chat/src/components/settings/persona/PersonaPresetCard';

/** 构造 shell 桩：返回带替换注入方式的人设配置 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaGet') {
			return {
				ok: true,
				summary: { name: '工作助手' },
				config: {
					version: 1,
					personality: 'default',
					delegationBias: 'gated',
					customIdentity: '',
					customPersona: '',
					agentName: '',
					userNickname: '',
					personalityNote: '',
					injectionMode: 'replace',
				},
				files: { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' },
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染预设编辑卡 */
function renderCard(shell: NonNullable<Window['yunaShell']>, onChanged?: () => void) {
	return render(
		<I18nProvider>
			<PersonaPresetCard shell={shell} personaId="p_work" onChanged={onChanged} />
		</I18nProvider>,
	);
}

it('展示原版人设的注入方式字段', async () => {
	renderCard(makeShell());
	expect(await screen.findByText('注入方式')).toBeInTheDocument();
	expect(screen.getByText('替换人格段')).toBeInTheDocument();
});

it('改名失焦后保存并通知外层刷新', async () => {
	const shell = makeShell();
	const onChanged = jest.fn();
	renderCard(shell, onChanged);
	const input = (await screen.findByDisplayValue('工作助手')) as HTMLInputElement;
	fireEvent.change(input, { target: { value: '工作助手新版' } });
	fireEvent.blur(input);
	await waitFor(() => {
		expect(shell.invoke).toHaveBeenCalledWith('settings:agentPersonaUpdate', {
			id: 'p_work',
			name: '工作助手新版',
		});
	});
	await waitFor(() => {
		expect(onChanged).toHaveBeenCalled();
	});
});
