/** 人设页：预设 Tab 渲染原行为档位卡，并从 RPC 读取行为设置 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import { PersonaSettingsPanel } from '../PersonaSettingsPanel';

/** 行为设置读取桩：返回完整默认档位 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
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

it('预设 Tab 展示行为档位卡', async () => {
	renderPanel();
	expect(screen.getByRole('tab', { name: '预设' })).toBeInTheDocument();
	expect(await screen.findByText('行为档位')).toBeInTheDocument();
	expect(screen.getByText('语气')).toBeInTheDocument();
	expect(screen.getByText('委派策略')).toBeInTheDocument();
});
