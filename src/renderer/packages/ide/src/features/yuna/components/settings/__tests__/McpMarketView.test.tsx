/**
 * McpMarketView 用例：确认后安装、取消不请求、防重复、失败重试、scope 展示、无 shell 降级。
 */
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { McpMarketView } from '../../../../../../../agent-chat/src/components/settings/McpMarketView';

// 市场精选会加载 markdown 渲染链，测试中替换为纯文本容器
jest.mock('react-markdown', () => ({
	__esModule: true,
	default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('remark-gfm', () => ({ __esModule: true, default: () => undefined }));

/** 平台 shell 最小替身 */
type Shell = NonNullable<Window['yunaShell']>;

/** 市场搜索结果条目（name 为包名短名，fullName 为完整 npm 包） */
const PACKAGE_ITEM = {
	name: 'mcp',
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

/** 渲染市场 MCP 视图（shell 允许为 null 以覆盖降级分支） */
function renderView(shell: Shell | null, keyword: string, onInstalled: () => void) {
	return render(
		<I18nProvider>
			<McpMarketView shell={shell} installedNames={[]} onInstalled={onInstalled} keyword={keyword} />
		</I18nProvider>,
	);
}

/** 构造安装请求可手动决议的 invoke mock */
function createDeferredInvoke() {
	// info 保存当前挂起安装请求的决议函数
	let resolveInstall: ((value: unknown) => void) | undefined;
	// info 全部通道调用记录
	const invoke = jest.fn((channel: string) => {
		if (channel === 'mcp:marketSearch') {
			return Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] });
		}
		if (channel === 'mcp:marketInstall') {
			return new Promise((resolvePromise) => {
				resolveInstall = resolvePromise;
			});
		}
		return Promise.resolve({ ok: true });
	});
	// info 手动决议当前安装请求
	const resolve = (value: unknown) => {
		resolveInstall?.(value);
	};
	return { invoke, resolve };
}

/** 统计指定通道的调用次数 */
function countChannel(invoke: jest.Mock, channel: string): number {
	return invoke.mock.calls.filter(([c]) => c === channel).length;
}

describe('McpMarketView', () => {
	it('无关键词时展示初始空态文案', () => {
		const shell = createShell(() => Promise.resolve({ ok: true, packages: [] }));
		renderView(shell, '', jest.fn());
		expect(screen.getByText(/输入关键词搜索 npm 上的 MCP server 包/)).toBeInTheDocument();
	});

	it('确认后才调用安装，并展示包信息、命令预览与 scope', async () => {
		const { invoke, resolve } = createDeferredInvoke();
		const onInstalled = jest.fn();
		renderView(createShell(invoke), 'demo', onInstalled);

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);

		// info 确认框出现，此时尚未发起安装请求
		const dialog = await screen.findByRole('dialog');
		expect(countChannel(invoke, 'mcp:marketInstall')).toBe(0);
		expect(within(dialog).getByText('mcp')).toBeInTheDocument();
		expect(within(dialog).getByText('@demo/mcp')).toBeInTheDocument();
		expect(within(dialog).getByText('npx -y @demo/mcp')).toBeInTheDocument();
		expect(within(dialog).getByText('安装范围')).toBeInTheDocument();
		expect(within(dialog).getByText('用户（宿主全局）')).toBeInTheDocument();
		expect(within(dialog).getByText(/暂不支持项目级安装/)).toBeInTheDocument();

		// info 显式确认后才调用安装
		fireEvent.click(within(dialog).getByRole('button', { name: '确认安装' }));
		await waitFor(() => expect(countChannel(invoke, 'mcp:marketInstall')).toBe(1));

		await act(async () => {
			resolve({ ok: true });
		});

		await waitFor(() => expect(onInstalled).toHaveBeenCalledTimes(1));
		expect(screen.getByText('mcp 安装成功。')).toBeInTheDocument();
		expect(screen.getByText('已写入用户（宿主全局） MCP 配置。')).toBeInTheDocument();
	});

	it('取消确认不发起安装请求', async () => {
		const { invoke } = createDeferredInvoke();
		renderView(createShell(invoke), 'demo', jest.fn());

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);

		const dialog = await screen.findByRole('dialog');
		fireEvent.click(within(dialog).getByRole('button', { name: /取\s*消/ }));

		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(countChannel(invoke, 'mcp:marketInstall')).toBe(0);
	});

	it('安装中确认按钮 loading 且禁用，重复确认不发起第二次请求', async () => {
		const { invoke, resolve } = createDeferredInvoke();
		renderView(createShell(invoke), 'demo', jest.fn());

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);

		const dialog = await screen.findByRole('dialog');
		const confirmButton = within(dialog).getByRole('button', { name: '确认安装' });
		fireEvent.click(confirmButton);

		await waitFor(() => expect(confirmButton).toBeDisabled());
		// info 进行中再次点击确认不得重复发起安装
		fireEvent.click(confirmButton);
		expect(countChannel(invoke, 'mcp:marketInstall')).toBe(1);

		await act(async () => {
			resolve({ ok: true });
		});
	});

	it('安装失败展示原因，重试需再次确认后才发起请求', async () => {
		const { invoke, resolve } = createDeferredInvoke();
		renderView(createShell(invoke), 'demo', jest.fn());

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);
		const dialog = await screen.findByRole('dialog');
		fireEvent.click(within(dialog).getByRole('button', { name: '确认安装' }));

		await act(async () => {
			resolve({ ok: false, error: 'registry down' });
		});

		const alert = await screen.findByRole('alert');
		expect(alert).toHaveTextContent('registry down');
		expect(alert).toHaveTextContent('mcp');
		expect(alert).toHaveTextContent('配置已恢复到安装前的状态');

		// info 失败后确认框关闭，保留错误横幅供重试
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		// info 重试先重新打开确认框，确认前不发起第二次请求
		fireEvent.click(screen.getByRole('button', { name: '重试安装' }));
		const retryDialog = await screen.findByRole('dialog');
		expect(countChannel(invoke, 'mcp:marketInstall')).toBe(1);

		fireEvent.click(within(retryDialog).getByRole('button', { name: '确认安装' }));
		await waitFor(() => expect(countChannel(invoke, 'mcp:marketInstall')).toBe(2));
	});

	it('无 shell 时降级提示市场通道不可用且不发起安装', async () => {
		const { invoke } = createDeferredInvoke();
		const view = renderView(createShell(invoke), 'demo', jest.fn());
		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });

		// info 模拟平台通道丢失后点击安装：走降级提示，不进入确认也不请求
		view.rerender(
			<I18nProvider>
				<McpMarketView shell={null} installedNames={[]} onInstalled={jest.fn()} keyword="demo" />
			</I18nProvider>,
		);
		fireEvent.click(installButton);

		expect(await screen.findByText(/市场通道不可用/, undefined, { timeout: 3000 })).toBeInTheDocument();
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(countChannel(invoke, 'mcp:marketInstall')).toBe(0);
	});

	it('搜索网络失败时展示网络失败空态，重试后恢复结果', async () => {
		// info 首次搜索失败，第二次重试成功
		let searchCalls = 0;
		const invoke = jest.fn((channel: string) => {
			if (channel === 'mcp:marketSearch') {
				searchCalls += 1;
				return searchCalls === 1
					? Promise.reject(new Error('offline'))
					: Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] });
			}
			return Promise.resolve({ ok: true });
		});
		renderView(createShell(invoke), 'demo', jest.fn());

		expect(
			await screen.findByText('无法连接 npm 市场，请检查网络后重试。', undefined, { timeout: 3000 }),
		).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: '重试搜索' }));

		expect(await screen.findByRole('button', { name: '安装' }, { timeout: 3000 })).toBeInTheDocument();
		expect(countChannel(invoke, 'mcp:marketSearch')).toBe(2);
	});

	it('搜索成功但无结果时展示带关键词的无结果空态', async () => {
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'missing', jest.fn());

		expect(
			await screen.findByText('未找到与“missing”匹配的 MCP 包。', undefined, { timeout: 3000 }),
		).toBeInTheDocument();
	});

	it('无 shell 初始时展示市场通道不可用空态', () => {
		renderView(null, '', jest.fn());
		expect(screen.getByText('当前环境无法访问 MCP 市场通道，无法搜索或安装。')).toBeInTheDocument();
	});

	it('已安装筛选为空时展示已安装空态', async () => {
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'demo', jest.fn());

		await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(screen.getByRole('tab', { name: '已安装' }));

		expect(await screen.findByText('当前筛选下还没有已安装的 MCP server。')).toBeInTheDocument();
	});

	it('按真实 npmLink 展示 npm 来源徽标', async () => {
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [PACKAGE_ITEM] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'demo', jest.fn());

		const badge = await screen.findByTitle('来源：npm registry', undefined, { timeout: 3000 });
		expect(badge).toHaveClass('ref-market-badge--source');
	});

	it('市场条目缺少来源字段时不展示来源徽标', async () => {
		const bareItem = { ...PACKAGE_ITEM, npmLink: '' };
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [bareItem] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'demo', jest.fn());

		await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		expect(document.querySelector('.ref-market-badge--source')).toBeNull();
	});

	it('未知来源不展示来源徽标', async () => {
		const unknownItem = { ...PACKAGE_ITEM, npmLink: '', source: 'mystery' };
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [unknownItem] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'demo', jest.fn());

		await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		expect(document.querySelector('.ref-market-badge--source')).toBeNull();
	});

	it('显式来源字段优先于 npmLink 展示', async () => {
		const gitItem = { ...PACKAGE_ITEM, npmLink: '', source: 'git' };
		const shell = createShell((channel) =>
			channel === 'mcp:marketSearch'
				? Promise.resolve({ ok: true, packages: [gitItem] })
				: Promise.resolve({ ok: true }),
		);
		renderView(shell, 'demo', jest.fn());

		expect(
			await screen.findByTitle('来源：Git 仓库', undefined, { timeout: 3000 }),
		).toBeInTheDocument();
	});

	it('安装中展示下载/注册阶段与禁用按钮，成功后展示完成阶段与后台连接提示', async () => {
		const { invoke, resolve } = createDeferredInvoke();
		renderView(createShell(invoke), 'demo', jest.fn());

		const installButton = await screen.findByRole('button', { name: '安装' }, { timeout: 3000 });
		fireEvent.click(installButton);
		const dialog = await screen.findByRole('dialog');

		// info 确认阶段：确认胶囊高亮，提示等待确认
		expect(screen.getByText('等待确认安装 mcp。')).toBeInTheDocument();
		expect(screen.getByText('确认').closest('.ref-mcp-market-stage')).toHaveClass('is-active');

		fireEvent.click(within(dialog).getByRole('button', { name: '确认安装' }));

		// info 安装阶段：下载与注册同时进行，安装按钮全部禁用
		expect(await screen.findByText('正在下载依赖并注册 mcp…')).toBeInTheDocument();
		expect(screen.getByText('下载').closest('.ref-mcp-market-stage')).toHaveClass('is-active');
		expect(screen.getByText('注册').closest('.ref-mcp-market-stage')).toHaveClass('is-active');
		const busyButtons = screen.getAllByRole('button', { name: '安装中…' });
		expect(busyButtons.length).toBeGreaterThan(0);
		busyButtons.forEach((button) => expect(button).toBeDisabled());

		await act(async () => {
			resolve({ ok: true });
		});

		// info 完成阶段：全部阶段完成，提示后台连接
		expect(await screen.findByText('mcp 安装成功。')).toBeInTheDocument();
		expect(screen.getByText('完成').closest('.ref-mcp-market-stage')).toHaveClass('is-done');
		expect(screen.getByText('已发起后台连接 mcp，可在 MCP 列表查看连接状态。')).toBeInTheDocument();
	});
});

