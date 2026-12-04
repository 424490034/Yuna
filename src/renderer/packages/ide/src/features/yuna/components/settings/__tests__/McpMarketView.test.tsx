/**
 * McpMarketView 用例：空态分层、安装中禁用防重复、成功/失败反馈与重试。
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../i18n';
import { McpMarketView } from '../McpMarketView';

// 市场精选会加载 markdown 渲染链，测试中替换为纯文本容器
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 平台 shell 最小替身 */
type Shell = NonNullable<Window['yunaShell']>;

/** 市场搜索结果条目 */
const PACKAGE_ITEM = {
	name: '@demo/mcp',
	description: 'demo package',
	version: '1.0.0',
	npmLink: 'https://example.com/demo',
	fullName: '@demo/mcp',
	scope: '@demo',
};

/** 构造只实现 invoke 的 shell */
function createShell(invoke: (channel: string) => Promise<unknown>): Shell {
	return { invoke } as unknown as Shell;
}

/** 渲染市场 MCP 视图 */
function renderView(shell: Shell, keyword: string, onInstalled: () => void) {
	return render(
		<I18nProvider>
			<McpMarketView shell={shell} installedNames={[]} onInstalled={onInstalled} keyword={keyword} />
		</I18nProvider>,
	);
}

describe('McpMarketView', () => {
	it('无关键词时展示初始空态文案', () => {
		const shell = createShell(() => Promise.resolve({ ok: true, packages: [] }));
		renderView(shell, '', jest.fn());
		expect(screen.getByText(/输入关键词搜索 npm 上的 MCP server 包/)).toBeInTheDocument();
	});

	it('安装中禁用所有安装按钮并展示进行反馈', async () => {
		let resolveInstall: ((value: unknown) => void) | undefined;
		const invoke = jest.fn((channel: string) => {
			if (channel === 'mcp:marketSearch') {
				return Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] });
			}
			return new Promise((resolve) => {
				resolveInstall = resolve;
			});
		});
		const onInstalled = jest.fn();
		renderView(createShell(invoke), 'demo', onInstalled);

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);

		await waitFor(() => expect(installButton).toBeDisabled());
		expect(screen.getByText(/正在安装 @demo\/mcp/)).toBeInTheDocument();

		// info 进行中再次点击不得重复发起安装
		fireEvent.click(installButton);
		const installCalls = invoke.mock.calls.filter(([channel]) => channel === 'mcp:marketInstall');
		expect(installCalls).toHaveLength(1);

		await act(async () => {
			resolveInstall?.({ ok: true });
		});

		await waitFor(() => expect(onInstalled).toHaveBeenCalledTimes(1));
		expect(screen.getByText('@demo/mcp 安装成功。')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '已安装' })).toBeDisabled();
	});

	it('安装失败展示原因并可重试', async () => {
		let attempt = 0;
		let resolveInstall: ((value: unknown) => void) | undefined;
		const invoke = jest.fn((channel: string) => {
			if (channel === 'mcp:marketSearch') {
				return Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] });
			}
			attempt += 1;
			return new Promise((resolve) => {
				resolveInstall = resolve;
			});
		});
		renderView(createShell(invoke), 'demo', jest.fn());

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);

		await act(async () => {
			resolveInstall?.({ ok: false, error: 'registry down' });
		});

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('registry down');
		expect(alert).toHaveTextContent('@demo/mcp');

		fireEvent.click(screen.getByRole('button', { name: '重试安装' }));
		await waitFor(() => expect(attempt).toBe(2));

		await act(async () => {
			resolveInstall?.({ ok: false, error: 'registry down' });
		});
	});
});
