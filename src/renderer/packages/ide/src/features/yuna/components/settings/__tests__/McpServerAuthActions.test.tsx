/**
 * McpServerAuthActions 用例：真实授权地址渲染/复制/本地打开、无地址不渲染空块、
 * 等待/超时/失败态、复制提示 2s 复位。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { McpServerAuthActions } from '../../../../../../../agent-chat/src/components/settings/McpServerAuthActions';

/** 渲染进程 shell 替身类型 */
type Shell = NonNullable<Window['yunaShell']>;

/** 构造授权 RPC 替身（仅 reauth 返回受控回包，其余通道返回成功） */
function makeShell(reauth: unknown): { shell: Shell; invoke: jest.Mock } {
	const invoke = jest.fn((channel: string) => {
		if (channel === 'mcp:reauthServer') {
			return Promise.resolve(reauth);
		}
		return Promise.resolve({ ok: true });
	});
	return { shell: { invoke } as unknown as Shell, invoke };
}

/** 渲染授权操作组件 */
function renderActions(shell: Shell): void {
	render(
		<I18nProvider>
			<McpServerAuthActions serverId="server-1" shell={shell} />
		</I18nProvider>,
	);
}

beforeEach(() => {
	jest.spyOn(message, 'success').mockReturnValue(undefined as unknown as ReturnType<typeof message.success>);
	jest.spyOn(message, 'error').mockReturnValue(undefined as unknown as ReturnType<typeof message.error>);
});

describe('McpServerAuthActions', () => {
	it('展示真实授权地址与等待态，并支持复制完整值', async () => {
		const url = 'https://auth.example.com/authorize?state=abc&code_challenge=xyz';
		const { shell, invoke } = makeShell({ ok: false, status: 'pending-auth', authorizationUrl: url });
		renderActions(shell);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));

		expect(await screen.findByText(url)).toBeInTheDocument();
		expect(screen.getByText('等待授权中…')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '复制链接' }));

		await waitFor(() => expect(invoke).toHaveBeenCalledWith('clipboard:writeText', url));
		expect(await screen.findByText('已复制')).toBeInTheDocument();
	});

	it('复制提示 2 秒后复位为复制链接', async () => {
		const url = 'https://auth.example.com/authorize?state=reset';
		const { shell } = makeShell({ ok: false, status: 'pending-auth', authorizationUrl: url });
		renderActions(shell);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));
		expect(await screen.findByText(url)).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '复制链接' }));
		expect(await screen.findByText('已复制')).toBeInTheDocument();

		await waitFor(() => expect(screen.getByText('复制链接')).toBeInTheDocument(), { timeout: 3000 });
		expect(screen.queryByText('已复制')).not.toBeInTheDocument();
	});

	it('点击本地打开时以真实地址调用外部浏览器通道', async () => {
		const url = 'https://auth.example.com/authorize?state=open';
		const { shell, invoke } = makeShell({ ok: false, status: 'pending-auth', authorizationUrl: url });
		renderActions(shell);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));
		expect(await screen.findByText(url)).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '在本地打开' }));

		await waitFor(() => expect(invoke).toHaveBeenCalledWith('shell:openExternalUrl', url));
	});

	it('无授权地址时只提示错误，不渲染空授权块', async () => {
		const { shell } = makeShell({ ok: false, status: 'error', error: '仅远程 server 支持 OAuth 授权' });
		const { container } = render(
			<I18nProvider>
				<McpServerAuthActions serverId="server-1" shell={shell} />
			</I18nProvider>,
		);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));

		await waitFor(() => expect(message.error).toHaveBeenCalledWith('仅远程 server 支持 OAuth 授权'));
		expect(container.querySelector('.ref-mcp-auth-block')).toBeNull();
	});

	it('宿主回包带超时原因时展示超时态', async () => {
		const url = 'https://auth.example.com/authorize?state=timeout';
		const { shell } = makeShell({
			ok: false,
			status: 'error',
			error: 'authorization timeout',
			authorizationUrl: url,
		});
		renderActions(shell);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));

		expect(await screen.findByText(url)).toBeInTheDocument();
		expect(screen.getByText('授权等待超时')).toBeInTheDocument();
	});

	it('宿主回包带普通失败原因时展示失败态与原因', async () => {
		const url = 'https://auth.example.com/authorize?state=failed';
		const { shell } = makeShell({
			ok: false,
			status: 'error',
			error: 'authorization failed',
			authorizationUrl: url,
		});
		renderActions(shell);

		fireEvent.click(screen.getByRole('button', { name: '重新授权' }));

		expect(await screen.findByText(url)).toBeInTheDocument();
		expect(screen.getByText('授权失败')).toBeInTheDocument();
		expect(screen.getByText('authorization failed')).toBeInTheDocument();
	});
});
