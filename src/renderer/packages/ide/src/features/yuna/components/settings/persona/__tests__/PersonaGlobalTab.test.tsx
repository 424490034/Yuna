/** 全局人设库：列表渲染、启停与全局生效操作 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import { PersonaGlobalTab } from '../PersonaGlobalTab';

/** 构造带两个人设的列表响应 */
function makeRegistry() {
	return {
		version: 1,
		activePersonaId: 'default',
		followOtherRuntimes: false,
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
			{
				id: 'p_work',
				name: '工作助手',
				enabled: false,
				source: 'manual',
				order: 1,
				targets: [],
				createdAt: 2,
				updatedAt: 2,
			},
		],
	};
}

/** 构造 shell 桩 */
function makeShell() {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'settings:agentPersonaList') {
			return {
				ok: true,
				registry: makeRegistry(),
				effectivePersonaId: 'default',
				matchedBy: 'global',
			};
		}
		return { ok: true };
	});
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染全局 Tab */
function renderTab(shell: NonNullable<Window['yunaShell']>) {
	return render(
		<I18nProvider>
			<PersonaGlobalTab shell={shell} selectedId="" onSelect={jest.fn()} onEdit={jest.fn()} />
		</I18nProvider>,
	);
}

it('展示人设列表与生效/启用状态', async () => {
	renderTab(makeShell());
	expect(await screen.findByText('默认人设')).toBeInTheDocument();
	expect(screen.getByText('工作助手')).toBeInTheDocument();
	expect(screen.getByText('全局生效')).toBeInTheDocument();
	expect(screen.getByText('未启用')).toBeInTheDocument();
});

it('启用停用人设时调用 RPC', async () => {
	const shell = makeShell();
	renderTab(shell);
	const row = (await screen.findByText('工作助手')).closest('.ref-mcp-server-row');
	expect(row).not.toBeNull();
	const enableButton = screen.getAllByRole('button', { name: '启用' })[0];
	fireEvent.click(enableButton);
	await waitFor(() => {
		expect(shell.invoke).toHaveBeenCalledWith('settings:agentPersonaSetEnabled', {
			id: 'p_work',
			enabled: true,
		});
	});
});
