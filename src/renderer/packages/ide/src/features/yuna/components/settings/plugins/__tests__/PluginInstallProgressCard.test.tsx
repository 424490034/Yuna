/**
 * 安装进度卡片用例：运行中取消、失败原因、回滚提示、空态不渲染、构建放行确认
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { PluginInstallProgressCard } from '../../../../../../../../agent-chat/src/components/settings/plugins/PluginInstallProgressCard';
import type { PluginInstallJobView } from '../../../../../../../../agent-chat/src/components/settings/plugins/usePluginInstallJob';

/** 构造任务视图 */
function makeJob(overrides: Partial<PluginInstallJobView> = {}): PluginInstallJobView {
	return {
		id: 'job-1',
		marketplaceName: 'demo-market',
		pluginName: 'demo',
		scope: 'user',
		status: 'running',
		phase: 'materializing',
		cancelRequested: false,
		startedAt: 1,
		...overrides,
	};
}

/** 渲染进度卡片 */
function renderCard(job: PluginInstallJobView | null, starting = false) {
	return render(
		<I18nProvider>
			<PluginInstallProgressCard
				job={job}
				starting={starting}
				cancelling={false}
				onCancel={jest.fn()}
				onRetry={jest.fn()}
				onAnswerBuildApproval={jest.fn().mockResolvedValue(undefined)}
			/>
		</I18nProvider>,
	);
}

describe('PluginInstallProgressCard', () => {
	it('无任务且未发起时不渲染空白卡片', () => {
		const { container } = renderCard(null, false);
		expect(container).toBeEmptyDOMElement();
	});

	it('运行中展示当前阶段并可取消', () => {
		const onCancel = jest.fn();
		render(
			<I18nProvider>
				<PluginInstallProgressCard
					job={makeJob()}
					starting={false}
					cancelling={false}
					onCancel={onCancel}
					onRetry={jest.fn()}
					onAnswerBuildApproval={jest.fn().mockResolvedValue(undefined)}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText(/正在安装/)).toBeInTheDocument();
		expect(screen.getByText(/下载并准备文件/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: /取消安装/ }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it('失败时展示可读原因、旧版本保留提示与重试', () => {
		const onRetry = jest.fn();
		render(
			<I18nProvider>
				<PluginInstallProgressCard
					job={makeJob({
						status: 'failed',
						phase: 'verifying',
						error: 'plugin-signature-untrusted',
						rollback: 'old-version-kept',
						finishedAt: 2,
					})}
					starting={false}
					cancelling={false}
					onCancel={jest.fn()}
					onRetry={onRetry}
					onAnswerBuildApproval={jest.fn().mockResolvedValue(undefined)}
				/>
			</I18nProvider>,
		);
		expect(screen.getByRole('alert')).toHaveTextContent('签名来源未受信任');
		expect(screen.getByText(/旧版本已保留/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: /重试安装/ }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	it('取消后展示取消状态并可重试', () => {
		render(
			<I18nProvider>
				<PluginInstallProgressCard
					job={makeJob({ status: 'cancelled', phase: 'materializing', finishedAt: 2 })}
					starting={false}
					cancelling={false}
					onCancel={jest.fn()}
					onRetry={jest.fn()}
					onAnswerBuildApproval={jest.fn().mockResolvedValue(undefined)}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('安装已取消。')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /重试安装/ })).toBeInTheDocument();
	});

	it('构建确认阶段展示脚本并回传放行决策', async () => {
		const onAnswer = jest.fn().mockResolvedValue(undefined);
		render(
			<I18nProvider>
				<PluginInstallProgressCard
					job={makeJob({
						phase: 'awaiting-build-approval',
						buildApproval: {
							pluginName: 'demo',
							scripts: [{ name: 'postinstall', command: 'node setup.js' }],
						},
					})}
					starting={false}
					cancelling={false}
					onCancel={jest.fn()}
					onRetry={jest.fn()}
					onAnswerBuildApproval={onAnswer}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText(/该插件包含构建脚本/)).toBeInTheDocument();
		expect(screen.getByText('postinstall')).toBeInTheDocument();
		expect(screen.getByText('node setup.js')).toBeInTheDocument();
		fireEvent.click(screen.getByRole('checkbox'));
		fireEvent.click(screen.getByRole('button', { name: /允许执行/ }));
		await waitFor(() => expect(onAnswer).toHaveBeenCalledWith('allow', true));
	});

	it('拒绝构建时回传 deny 且不记住', async () => {
		const onAnswer = jest.fn().mockResolvedValue(undefined);
		render(
			<I18nProvider>
				<PluginInstallProgressCard
					job={makeJob({
						phase: 'awaiting-build-approval',
						buildApproval: { pluginName: 'demo', scripts: [] },
					})}
					starting={false}
					cancelling={false}
					onCancel={jest.fn()}
					onRetry={jest.fn()}
					onAnswerBuildApproval={onAnswer}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByRole('button', { name: /拒绝并继续安装/ }));
		await waitFor(() => expect(onAnswer).toHaveBeenCalledWith('deny', false));
	});
});
