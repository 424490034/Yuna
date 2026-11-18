/**
 * 安装进度卡片用例：运行中取消、失败原因、回滚提示、空态不渲染
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../i18n';
import { PluginInstallProgressCard } from '../PluginInstallProgressCard';
import type { PluginInstallJobView } from '../usePluginInstallJob';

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
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('安装已取消。')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: /重试安装/ })).toBeInTheDocument();
	});
});
