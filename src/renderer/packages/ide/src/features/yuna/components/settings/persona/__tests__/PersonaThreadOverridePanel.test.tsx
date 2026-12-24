/** 线程覆盖面板：会话选择使用 VoidSelect 且无原生 select */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaThreadOverridePanel } from '../../../../../../../../agent-chat/src/components/settings/persona/PersonaThreadOverridePanel';

/** 构造线程列表响应 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'threads:listLight') {
			return { ok: true, threads: [{ id: 't1', title: '线程一' }], currentId: 't1' };
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

it('线程覆盖面板使用 VoidSelect 且无原生 select', async () => {
	const { container } = render(
		<I18nProvider>
			<PersonaThreadOverridePanel
				shell={makeShell()}
				registry={{
					version: 1,
					activePersonaId: 'p1',
					applyScopes: { ide: true, runtimes: false },
					stCompatEnabled: false,
					revision: 1,
					personas: [],
					threadOverrides: {},
				}}
				personaId="p1"
				onChanged={jest.fn()}
			/>
		</I18nProvider>,
	);
	expect(await screen.findByText('线程一')).toBeInTheDocument();
	expect(container.querySelector('select')).toBeNull();
	expect(container.querySelector('.ref-void-select-trigger')).not.toBeNull();
});
