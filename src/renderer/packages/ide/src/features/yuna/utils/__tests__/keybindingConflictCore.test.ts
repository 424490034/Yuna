// info keybindingConflictCore 测试：规范化 / claims / 冲突 / 默认键让位 / 平台键帽

import {
	applyYieldingDefaults,
	buildKeybindingClaims,
	canonicalKeyId,
	canonicalKeyList,
	canonicalKeySequence,
	detectKeybindingConflicts,
	type KeybindingEntry,
} from '../keybindingConflictCore';
import { formatKeyHint, formatKeyListHint, formatKeySequenceHint } from '../keyHint';

describe('canonicalKeyId', () => {
	it('修饰键按 ctrl+alt+shift+meta 排序且乱序等价', () => {
		expect(canonicalKeyId('shift+meta+alt+ctrl+a')).toBe('ctrl+alt+shift+meta+a');
		expect(canonicalKeyId('meta+a')).toBe(canonicalKeyId('a+meta'));
		expect(canonicalKeyId('Ctrl + Shift + A')).toBe('ctrl+shift+a');
	});

	it('esc/return 与 super/cmd/win 别名归一', () => {
		expect(canonicalKeyId('ESC')).toBe('escape');
		expect(canonicalKeyId('Return')).toBe('enter');
		expect(canonicalKeyId('super+q')).toBe('meta+q');
		expect(canonicalKeyId('cmd+q')).toBe('meta+q');
		expect(canonicalKeyId('Win+q')).toBe('meta+q');
	});

	it('加号键与空格键正确归一', () => {
		expect(canonicalKeyId('ctrl++')).toBe('ctrl++');
		expect(canonicalKeyId(' ')).toBe('space');
	});
});

describe('canonicalKeySequence / canonicalKeyList', () => {
	it('多段 chord 逐段归一且保持顺序', () => {
		expect(canonicalKeySequence('Shift+Ctrl+K  ArrowLeft')).toBe('ctrl+shift+k arrowleft');
	});

	it('键位列表规范化后去重保序', () => {
		expect(canonicalKeyList(['Ctrl+A', 'ctrl+a', ' A '])).toEqual(['ctrl+a', 'a']);
		expect(canonicalKeyList(undefined)).toEqual([]);
	});
});

describe('claims 与冲突检测', () => {
	const userEntries: KeybindingEntry[] = [
		{ actionId: 'editor.save', keys: ['ctrl+shift+s'], source: 'user' },
		{ actionId: 'editor.saveAs', keys: ['Shift+Ctrl+S'], source: 'user' },
	];

	it('claims 统计每个和弦的动作占用', () => {
		const claims = buildKeybindingClaims(userEntries);
		expect(claims.byKey.get('ctrl+shift+s')).toEqual(['editor.save', 'editor.saveAs']);
		expect(claims.byAction.get('editor.save')).toEqual(['ctrl+shift+s']);
	});

	it('同键多动作（修饰键乱序）产生一条冲突', () => {
		expect(detectKeybindingConflicts(userEntries)).toEqual([
			{ key: 'ctrl+shift+s', actionIds: ['editor.save', 'editor.saveAs'] },
		]);
	});

	it('默认键不算冲突，仅用户绑定互相冲突', () => {
		const defaults: KeybindingEntry[] = [
			{ actionId: 'editor.a', keys: ['ctrl+k'] },
			{ actionId: 'editor.b', keys: ['ctrl+k'] },
		];
		expect(detectKeybindingConflicts(defaults)).toEqual([]);
		expect(detectKeybindingConflicts(defaults, { includeDefaults: true })).toEqual([
			{ key: 'ctrl+k', actionIds: ['editor.a', 'editor.b'] },
		]);
		// 用户绑定与默认键同键时默认键让位，不产生冲突
		expect(
			detectKeybindingConflicts([
				{ actionId: 'editor.default', keys: ['ctrl+k'] },
				{ actionId: 'editor.user', keys: ['ctrl+k'], source: 'user' },
			])
		).toEqual([]);
	});
});

describe('applyYieldingDefaults', () => {
	it('用户占用默认键时从默认动作上移除该键', () => {
		const entries: KeybindingEntry[] = [
			{ actionId: 'editor.followUp', keys: ['ctrl+q', 'ctrl+enter'] },
			{ actionId: 'editor.custom', keys: ['ctrl+q'], source: 'user' },
		];
		const resolved = applyYieldingDefaults({
			entries,
			yieldingDefaults: [{ actionId: 'editor.followUp', key: 'ctrl+q' }],
		});
		expect(resolved[0].keys).toEqual(['ctrl+enter']);
		expect(resolved[1]).toEqual(entries[1]);
	});

	it('未被用户占用时默认键保留', () => {
		const entries: KeybindingEntry[] = [{ actionId: 'editor.followUp', keys: ['ctrl+q'] }];
		const resolved = applyYieldingDefaults({
			entries,
			yieldingDefaults: [{ actionId: 'editor.followUp', key: 'ctrl+q' }],
		});
		expect(resolved[0].keys).toEqual(['ctrl+q']);
	});
});

describe('平台键帽格式化', () => {
	it('macOS 使用 ⌃⌥⇧⌘ 符号', () => {
		expect(formatKeyHint('ctrl+alt+shift+meta+a', 'darwin')).toBe('⌃⌥⇧⌘A');
		expect(formatKeyHint('meta+k', 'darwin')).toBe('⌘K');
	});

	it('Windows/Linux 使用文字修饰键并按顺序拼接', () => {
		expect(formatKeyHint('ctrl+alt+shift+meta+a', 'win32')).toBe('Ctrl+Alt+Shift+Win+A');
		expect(formatKeyHint('ctrl+alt+shift+meta+a', 'linux')).toBe('Ctrl+Alt+Shift+Win+A');
		expect(formatKeyHint('shift+ctrl+c', 'win32')).toBe('Ctrl+Shift+C');
	});

	it('特殊键、功能键、符号键与空绑定', () => {
		expect(formatKeyHint('ctrl+arrowleft', 'win32')).toBe('Ctrl+Left');
		expect(formatKeyHint('escape', 'darwin')).toBe('Esc');
		expect(formatKeyHint('f5', 'win32')).toBe('F5');
		expect(formatKeyHint('ctrl++', 'win32')).toBe('Ctrl++');
		expect(formatKeyHint('', 'win32')).toBe('');
	});

	it('chord 序列用空格、备选键位用斜杠', () => {
		expect(formatKeySequenceHint('ctrl+k w', 'win32')).toBe('Ctrl+K W');
		expect(formatKeySequenceHint('ctrl+k w', 'darwin')).toBe('⌃K W');
		expect(formatKeyListHint(['ctrl+c', 'escape'], 'win32')).toBe('Ctrl+C/Esc');
	});
});
