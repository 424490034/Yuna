/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n';
import { BrowserFingerprintEditorFields } from '../../../../../../../agent-chat/src/components/settings/SettingsBrowserFingerprintEditor';

/** 渲染指纹编辑器并返回 onChange 记录 */
function renderEditor(fp: Parameters<typeof BrowserFingerprintEditorFields>[0]['fp']) {
	const onPatch = jest.fn();
	render(
		<I18nProvider>
			<BrowserFingerprintEditorFields fp={fp} onPatch={onPatch} t={(key: string) => key} />
		</I18nProvider>
	);
	return onPatch;
}

describe('BrowserFingerprintEditorFields', () => {
	it('空指纹下默认展示关闭，切换开启时写入显式 true（可独立生效）', () => {
		const onPatch = renderEditor({});
		const toggle = screen.getByRole('switch', { name: 'settings.browser.fingerprintMaskWebdriverTitle' });
		expect(toggle).toHaveAttribute('aria-checked', 'false');
		fireEvent.click(toggle);
		expect(onPatch).toHaveBeenCalledWith({ maskWebdriver: true });
	});

	it('已有其他伪装字段时未设置 mask 展示为开启，切换关闭写 false', () => {
		const onPatch = renderEditor({ platform: 'Win32' });
		const toggle = screen.getByRole('switch', { name: 'settings.browser.fingerprintMaskWebdriverTitle' });
		expect(toggle).toHaveAttribute('aria-checked', 'true');
		fireEvent.click(toggle);
		expect(onPatch).toHaveBeenCalledWith({ maskWebdriver: false });
	});

	it('清空指纹同时清除画布/音频噪声种子，避免残留噪声仍执行', () => {
		const onPatch = renderEditor({
			platform: 'Win32',
			canvasNoiseSeed: 123,
			audioNoiseSeed: 456,
		});
		fireEvent.click(screen.getByRole('button', { name: /settings.browser.fingerprintPresetClear/ }));
		const patch = onPatch.mock.calls[0]?.[0] as Record<string, unknown>;
		expect(patch).toHaveProperty('canvasNoiseSeed');
		expect(patch).toHaveProperty('audioNoiseSeed');
		expect(patch.canvasNoiseSeed).toBeUndefined();
		expect(patch.audioNoiseSeed).toBeUndefined();
	});
});
