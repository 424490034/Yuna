/** 人设页：主 Tab 内部预设页渲染行为档位卡，并展示各开源库 Tab */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaSettingsPanel } from '../../../../../../../../agent-chat/src/components/settings/persona/PersonaSettingsPanel';

/** 行为设置读取桩：返回完整默认档位 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaList') {
			return {
				ok: true,
				effectivePersonaId: 'default',
				matchedBy: 'global',
				registry: {
					version: 1,
					activePersonaId: 'default',
					applyScopes: { ide: true, harness: true, runtimes: false },
					stCompatEnabled: false,
					revision: 1,
					personas: [
						{
							id: 'default',
							name: '默认人设',
							enabled: true,
							source: 'legacy',
							order: 0,
							targets: [],
							createdAt: 1,
							updatedAt: 1,
						},
					],
					threadOverrides: {},
				},
			};
		}
		if (channel === 'settings:agentBehaviorGet') {
			return {
				ok: true,
				behavior: {
					personality: 'friendly',
					delegationBias: 'gated',
					customIdentity: '',
					customPersona: '',
					agentName: 'Yuna',
					userNickname: 'Sir',
					personalityNote: '',
				},
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染人设页 */
function renderPanel() {
	return render(
		<I18nProvider>
			<PersonaSettingsPanel shell={makeShell()} />
		</I18nProvider>
	);
}

it('展示基础人设与保留的开源库 Tab，原版预设页渲染行为档位卡', async () => {
	renderPanel();
	for (const name of ['原版人设', '人设作用域', '人格管理']) {
		expect(screen.getByRole('tab', { name })).toBeInTheDocument();
	}
	expect(screen.queryByRole('tab', { name: '角色卡 / 酒馆' })).not.toBeInTheDocument();
	expect(screen.queryByRole('tab', { name: '人格工坊' })).not.toBeInTheDocument();
	expect(screen.queryByRole('tab', { name: '鲸鱼灵魂' })).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole('tab', { name: '预设' }));
	expect(await screen.findByText('行为档位')).toBeInTheDocument();
	expect(screen.getByText('语气')).toBeInTheDocument();
	expect(screen.getByText('委派策略')).toBeInTheDocument();
});
