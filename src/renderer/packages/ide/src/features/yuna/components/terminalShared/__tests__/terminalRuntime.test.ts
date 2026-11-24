/**
 * 终端运行时共享实现单测：粘贴行为、备用屏判定与双出口一致性。
 */
import * as sharedRuntime from '../terminalRuntime';
import * as editorRuntime from '../../editor/terminalShared/terminalRuntime';
import * as windowRuntime from '../../terminalWindow/terminalRuntime';

// 宽松设置：仅关注多行确认
const looseSettings = { trimWhitespaceOnPaste: false, warnOnMultilinePaste: true };

// 严格设置：粘贴时修剪空白
const trimSettings = { trimWhitespaceOnPaste: true, warnOnMultilinePaste: false };

describe('terminalRuntime 共享实现', () => {
	it('两处旧出口与共享模块导出同一实现', () => {
		expect(editorRuntime.prepareTerminalPasteText).toBe(sharedRuntime.prepareTerminalPasteText);
		expect(editorRuntime.isTerminalAlternateScreen).toBe(sharedRuntime.isTerminalAlternateScreen);
		expect(editorRuntime.playAudibleTerminalBell).toBe(sharedRuntime.playAudibleTerminalBell);
		expect(windowRuntime.prepareTerminalPasteText).toBe(sharedRuntime.prepareTerminalPasteText);
		expect(windowRuntime.isTerminalAlternateScreen).toBe(sharedRuntime.isTerminalAlternateScreen);
		expect(windowRuntime.playAudibleTerminalBell).toBe(sharedRuntime.playAudibleTerminalBell);
	});

	it('统一换行为 CR', async () => {
		const result = await sharedRuntime.prepareTerminalPasteText('a\r\nb\nc', looseSettings, false, () => true);
		expect(result).toBe('a\rb\rc');
	});

	it('备用屏跳过多行确认', async () => {
		const confirmPaste = jest.fn(() => false);
		const result = await sharedRuntime.prepareTerminalPasteText('a\nb', looseSettings, true, confirmPaste);
		expect(result).toBe('a\rb');
		expect(confirmPaste).not.toHaveBeenCalled();
	});

	it('多行粘贴取消返回 null', async () => {
		const result = await sharedRuntime.prepareTerminalPasteText('a\nb', looseSettings, false, () => false);
		expect(result).toBeNull();
	});

	it('多行粘贴确认后返回归一化文本', async () => {
		const confirmPaste = jest.fn(() => true);
		const result = await sharedRuntime.prepareTerminalPasteText('a\nb\n', looseSettings, false, confirmPaste);
		expect(result).toBe('a\rb\r');
		expect(confirmPaste).toHaveBeenCalledWith('a\nb\n');
	});

	it('单行粘贴按设置修剪首尾空白', async () => {
		const result = await sharedRuntime.prepareTerminalPasteText('  value  ', trimSettings, false, () => true);
		expect(result).toBe('value');
	});

	it('单行尾部换行按设置移除', async () => {
		const result = await sharedRuntime.prepareTerminalPasteText('value\n', trimSettings, false, () => true);
		expect(result).toBe('value');
	});

	it('按缓冲区类型判定备用屏', () => {
		expect(sharedRuntime.isTerminalAlternateScreen({ buffer: { active: { type: 'alternate' } } })).toBe(true);
		expect(sharedRuntime.isTerminalAlternateScreen({ buffer: { active: { type: 'normal' } } })).toBe(false);
	});
});
