// info terminalHotkeyUtil 测试：canonical 比较归一且不改变既有显示格式

import { canonicalKeystrokeName, canonicalKeystrokeString, getKeystrokeName } from '../terminalHotkeyUtil';

describe('terminalHotkeyUtil canonical 比较', () => {
	it('修饰键乱序与大小写等价', () => {
		expect(canonicalKeystrokeString('Shift-Ctrl-C', 'Win', 'Alt')).toBe('ctrl+shift+c');
		expect(canonicalKeystrokeName(['Ctrl', 'Shift', 'C'], 'Win', 'Alt')).toBe('ctrl+shift+c');
	});

	it('macOS 符号修饰键归一为 canonical 顺序', () => {
		expect(canonicalKeystrokeString('⌘-⌥-Shift-I', '⌘', '⌥')).toBe('alt+shift+meta+i');
	});

	it('展示格式保持既有修饰键顺序', () => {
		expect(getKeystrokeName(['⌘', '⌥', 'Shift', 'I'], '⌘', '⌥')).toBe('⌘-⌥-Shift-I');
	});
});
