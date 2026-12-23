/**
 * 插件诊断弹窗用例：加载态、错误态、正常四级结论渲染、级别着色
 */
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PluginDoctorModal, type PluginDoctorReportView } from '../../../../../../../../agent-chat/src/components/settings/plugins/PluginDoctorModal';

/** 构造诊断报告 */
function makeReport(overrides: Partial<PluginDoctorReportView> = {}): PluginDoctorReportView {
	return {
		installDir: '/plugins/demo',
		pluginName: 'demo',
		severity: 'ok',
		checks: [
			{ id: 'manifest', title: '插件清单', severity: 'ok', detail: '识别为 dsh-bundle，入口 lib/index.js' },
			{ id: 'services', title: '依赖服务', severity: 'ok', detail: '依赖服务均已提供' },
			{ id: 'preflight', title: '环境前置', severity: 'ok', detail: '环境依赖均已满足' },
			{ id: 'activation', title: '激活状态', severity: 'ok', detail: '已激活，贡献已注册' },
		],
		summary: '插件状态正常，可正常使用。',
		...overrides,
	};
}

/** 造一个返回指定响应的 shell */
function makeShell(response: unknown) {
	return {
		invoke: jest.fn(async () => response),
	} as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染弹窗 */
function renderModal(shell: NonNullable<Window['yunaShell']> | null, installDir: string | null) {
	return render(
		<I18nProvider>
			<PluginDoctorModal shell={shell} installDir={installDir} pluginName="demo" onClose={jest.fn()} />
		</I18nProvider>,
	);
}

/** 打开前提供弹层挂载根（弹窗挂到窗口根容器 #root） */
function ensureRoot(): void {
	if (!document.getElementById('root')) {
		const root = document.createElement('div');
		root.id = 'root';
		document.body.appendChild(root);
	}
}

describe('PluginDoctorModal', () => {
	beforeEach(() => {
		ensureRoot();
	});

	it('关闭态不发请求', () => {
		const shell = makeShell({ ok: true, report: makeReport() });
		renderModal(shell, null);
		expect(shell.invoke).not.toHaveBeenCalled();
	});

	it('加载成功后展示摘要与四项结论', async () => {
		const shell = makeShell({ ok: true, report: makeReport() });
		renderModal(shell, '/plugins/demo');
		await waitFor(() => expect(screen.getByText('插件状态正常，可正常使用。')).toBeInTheDocument());
		expect(screen.getByText('插件清单')).toBeInTheDocument();
		expect(screen.getByText('依赖服务')).toBeInTheDocument();
		expect(screen.getByText('环境前置')).toBeInTheDocument();
		expect(screen.getByText('激活状态')).toBeInTheDocument();
		expect(screen.getByText('/plugins/demo')).toBeInTheDocument();
	});

	it('失败项展示缺口服务键', async () => {
		const shell = makeShell({
			ok: true,
			report: makeReport({
				severity: 'error',
				summary: '插件无法使用：依赖服务（IDE 未提供该插件所需的服务）。',
				checks: [
					{ id: 'manifest', title: '插件清单', severity: 'ok', detail: '识别为 dsh-bundle' },
					{
						id: 'services',
						title: '依赖服务',
						severity: 'error',
						detail: 'IDE 未提供该插件所需的服务',
						targets: ['mcpManager', 'terminalController'],
					},
					{ id: 'preflight', title: '环境前置', severity: 'ok', detail: '环境依赖均已满足' },
					{ id: 'activation', title: '激活状态', severity: 'error', detail: '未激活' },
				],
			}),
		});
		renderModal(shell, '/plugins/demo');
		await waitFor(() => expect(screen.getByText('mcpManager')).toBeInTheDocument());
		expect(screen.getByText('terminalController')).toBeInTheDocument();
		expect(screen.getByText('插件无法使用：依赖服务（IDE 未提供该插件所需的服务）。')).toBeInTheDocument();
		expect(screen.getAllByText('异常').length).toBeGreaterThan(0);
	});

	it('后端报错时展示错误提示', async () => {
		const shell = makeShell({ ok: false, error: 'invalid-install-dir' });
		renderModal(shell, '/plugins/demo');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('invalid-install-dir'));
	});
});
