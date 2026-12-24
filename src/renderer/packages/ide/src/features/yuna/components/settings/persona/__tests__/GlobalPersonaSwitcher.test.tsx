/** 全局人设切换器：使用 VoidSelect 渲染，不出现原生 select */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { GlobalPersonaSwitcher } from '../../../../../../../../agent-chat/src/components/settings/persona/GlobalPersonaSwitcher';

/** 构造人设列表响应 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaList') {
			return {
				ok: true,
				effectivePersonaId: 'p1',
				matchedBy: 'global',
				registry: {
					version: 1,
					activePersonaId: 'p1',
					applyScopes: { ide: true, harness: true, runtimes: false },
					stCompatEnabled: false,
					revision: 1,
					personas: [
						{
							id: 'p1',
							name: '工作助手',
							enabled: true,
							source: 'manual',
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
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

it('全局人设切换器使用 VoidSelect 且无原生 select', async () => {
	const { container } = render(
		<I18nProvider>
			<GlobalPersonaSwitcher shell={makeShell()} />
		</I18nProvider>,
	);
	expect(await screen.findByText('工作助手')).toBeInTheDocument();
	expect(container.querySelector('select')).toBeNull();
	expect(container.querySelector('.ref-void-select-trigger')).not.toBeNull();
});
