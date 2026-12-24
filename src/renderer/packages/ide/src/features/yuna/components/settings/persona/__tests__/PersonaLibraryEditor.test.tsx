/** 库人设编辑器：注入方式使用 VoidSelect 且无原生 select */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PersonaLibraryEditor } from '../../../../../../../../agent-chat/src/components/settings/persona/PersonaLibraryEditor';

/** 构造人设读取响应 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaGet') {
			return {
				ok: true,
				summary: { name: '库人设' },
				config: { injectionMode: 'replace' },
				files: { IDENTITY: '', SOUL: '', AGENTS: '', USER: '' },
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

it('库人设编辑器使用 VoidSelect 且无原生 select', async () => {
	const { container } = render(
		<I18nProvider>
			<PersonaLibraryEditor shell={makeShell()} personaId="p1" readOnly={false} onSaved={jest.fn()} />
		</I18nProvider>,
	);
	expect(await screen.findByDisplayValue('库人设')).toBeInTheDocument();
	expect(container.querySelector('select')).toBeNull();
	expect(container.querySelector('.ref-void-select-trigger')).not.toBeNull();
});
