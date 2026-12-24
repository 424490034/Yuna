/**
 * 插件升级预览弹窗用例：原因徽标、降级/非法禁用升级、合法升级可执行与旧数据兼容
 */
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import {
	PluginUpgradePreviewModal,
	type PluginUpgradePreviewRow,
} from '../../../../../../../agent-chat/src/components/settings/PluginUpgradePreviewModal';

/** 渲染预览弹窗 */
function renderModal(rows: PluginUpgradePreviewRow[], onConfirm = jest.fn()) {
	return render(
		<I18nProvider>
			<PluginUpgradePreviewModal
				open
				pluginName="demo"
				rows={rows}
				busy={false}
				onConfirm={onConfirm}
				onCancel={jest.fn()}
			/>
		</I18nProvider>
	);
}

describe('PluginUpgradePreviewModal', () => {
	it('合法升级展示原因徽标并允许执行升级', async () => {
		const onConfirm = jest.fn();
		renderModal(
			[{ scope: 'user', from: '1.0.0', to: '2.0.0', change: 'upgrade', reason: 'upgrade' }],
			onConfirm
		);

		expect(await screen.findByText('可升级')).toBeInTheDocument();
		const confirm = screen.getByRole('button', { name: '执行升级' });
		expect(confirm).toBeEnabled();
		fireEvent.click(confirm);
		expect(onConfirm).toHaveBeenCalledTimes(1);
	});

	it('降级展示原因徽标并禁用升级按钮且带提示 title', async () => {
		renderModal([
			{ scope: 'user', from: '2.0.0', to: '1.0.0', change: 'downgrade', reason: 'downgrade' },
		]);

		expect(await screen.findByText('将降级')).toBeInTheDocument();
		const confirm = screen.getByRole('button', { name: '执行升级' });
		expect(confirm).toBeDisabled();
		expect(confirm).toHaveAttribute('title', '存在降级或非法版本，已禁用升级按钮。');
	});

	it('非法版本展示原因徽标并禁用升级按钮', async () => {
		renderModal([
			{ scope: 'user', from: '1.0.0', to: 'latest', change: 'upgrade', reason: 'invalid-version' },
		]);

		expect(await screen.findByText('版本号非法')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '执行升级' })).toBeDisabled();
	});

	it('缺失版本与未受信任来源只展示原因不阻断升级', async () => {
		renderModal([
			{ scope: 'user', from: null, to: '2.0.0', change: null, reason: 'missing-version' },
			{ scope: 'project', from: '1.0.0', to: '2.0.0', change: 'upgrade', reason: 'untrusted-source' },
		]);

		expect(await screen.findByText('版本缺失')).toBeInTheDocument();
		expect(screen.getByText('来源未受信任')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '执行升级' })).toBeEnabled();
	});

	it('旧数据缺少 reason 时按 change 兼容推断原因', async () => {
		renderModal([{ scope: 'user', from: '1.0.0', to: '2.0.0', change: 'upgrade' }]);

		expect(await screen.findByText('可升级')).toBeInTheDocument();
		expect(screen.getByRole('button', { name: '执行升级' })).toBeEnabled();
	});
});
