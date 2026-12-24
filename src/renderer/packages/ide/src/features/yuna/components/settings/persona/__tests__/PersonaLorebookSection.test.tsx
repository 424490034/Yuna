/** 世界书只读列表与匹配预览 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaLorebookSection } from '../PersonaLorebookSection';

/** 世界书摘要 */
function makeSummary() {
	return {
		name: '测试世界书',
		entryCount: 1,
		enabledCount: 1,
		scanDepth: 2,
		tokenBudget: null,
		recursive: true,
		entries: [
			{
				uid: '0',
				comment: '龙焰设定',
				keys: ['龙'],
				secondaryKeys: [],
				enabled: true,
				constant: false,
				order: 10,
				position: 0,
				depth: 4,
				group: '',
				sticky: null,
				cooldown: null,
				delay: null,
				probability: 100,
			},
		],
	};
}

/** 构造 shell 桩 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaReadLorebook') {
			return { ok: true, summary: makeSummary() };
		}
		if (channel === 'settings:agentPersonaPreviewLorebook') {
			return {
				ok: true,
				preview: {
					summary: makeSummary(),
					matched: [
						{
							uid: '0',
							comment: '龙焰设定',
							position: 0,
							depth: 4,
							role: 'system',
							order: 10,
							content: '龙焰内容',
						},
					],
				},
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

it('展示世界书条目并执行匹配预览', async () => {
	const shell = makeShell();
	render(
		<I18nProvider>
			<PersonaLorebookSection shell={shell} personaId="p1" />
		</I18nProvider>,
	);
	expect(await screen.findByText('龙焰设定')).toBeInTheDocument();
	expect(screen.getByText('龙')).toBeInTheDocument();

	fireEvent.change(screen.getByRole('textbox'), { target: { value: '龙' } });
	fireEvent.click(screen.getByRole('button', { name: '测试匹配' }));
	await waitFor(() => {
		expect(screen.getByText('龙焰内容')).toBeInTheDocument();
	});
	expect(shell.invoke).toHaveBeenCalledWith('settings:agentPersonaPreviewLorebook', {
		id: 'p1',
		text: '龙',
	});
});
