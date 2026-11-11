/**
 * 设置页弹层栈顺序测试：子弹层先于基底设置页关闭。
 */
import { fireEvent, render } from '@testing-library/react';

import {
	SettingsOverlayStackProvider,
	useSettingsOverlayEscape,
} from '../settingsOverlayStack';

/** 等待 Esc 延迟判定 */
async function flushEscape(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 5));
}

/** 基底设置页（后注册也要固定在栈底） */
function BaseSettings({ onClose }: { onClose: () => void }): null {
	useSettingsOverlayEscape(true, onClose, { base: true });
	return null;
}

/** 子弹层（effect 先执行，注册更早） */
function ChildOverlay({ onClose }: { onClose: () => void }): null {
	useSettingsOverlayEscape(true, onClose);
	return null;
}

describe('settingsOverlayStack Esc 顺序', () => {
	it('先关闭子弹层，再关闭设置页', async () => {
		const onSettingsClose = jest.fn();
		const onOverlayClose = jest.fn();
		const { rerender } = render(
			<SettingsOverlayStackProvider>
				<BaseSettings onClose={onSettingsClose} />
				<ChildOverlay onClose={onOverlayClose} />
			</SettingsOverlayStackProvider>
		);

		fireEvent.keyDown(window, { key: 'Escape' });
		await flushEscape();
		expect(onOverlayClose).toHaveBeenCalledTimes(1);
		expect(onSettingsClose).not.toHaveBeenCalled();

		// info 子弹层关闭后注销，下一次 Esc 才关闭设置页
		rerender(
			<SettingsOverlayStackProvider>
				<BaseSettings onClose={onSettingsClose} />
			</SettingsOverlayStackProvider>
		);
		fireEvent.keyDown(window, { key: 'Escape' });
		await flushEscape();
		expect(onSettingsClose).toHaveBeenCalledTimes(1);
	});
});
