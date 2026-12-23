/**
 * terminalSettings 测试 — 终端设置归一化/迁移/预览/预设
 *
 * 覆盖：profile 选择器字段夹取 / 遗留字段迁移 / SSH 启动预览 / 显示预设隔离 /
 * env 计数 / 扩展交互字段 / win32 平台默认 / 内置 profile id 保留 / 身份文件迁移 /
 * 内置 profile 克隆 / 内置与自定义 profile 共同解析
 */

import {
	applyTerminalDisplayPreset,
	applyTerminalProfileGroupReorder,
	applyWindowProjectPathToPayload,
	buildTerminalProfileLaunchPreview,
	cloneTerminalProfile,
	countTerminalProfileEnvEntries,
	defaultTerminalSettings,
	getBuiltinTerminalProfiles,
	normalizeTerminalSettings,
	resolveTerminalProfile,
	sortTerminalProfilesByOrder,
	type TerminalProfile,
} from '../../../../../../../agent-chat/src/components/terminalWindow/terminalSettings';

describe('terminalSettings', () => {
	it('normalizes profile selector list settings', () => {
		const base = defaultTerminalSettings();
		expect(base.profileSelectorRecentMax).toBe(3);
		expect(base.profileSelectorShowBuiltin).toBe(true);
		expect(base.profileTypeDefaults.local).toEqual({});
		expect(base.profileTypeDefaults.ssh).toEqual({});
		const clamped = normalizeTerminalSettings({
			profileSelectorRecentMax: 999,
			profileSelectorShowBuiltin: false,
		});
		expect(clamped.profileSelectorRecentMax).toBe(50);
		expect(clamped.profileSelectorShowBuiltin).toBe(false);
		const withDefaults = normalizeTerminalSettings({
			profileTypeDefaults: {
				local: { shell: '/bin/zsh', id: 'x', builtinKey: 'y' },
				ssh: { sshPort: 2222 },
			},
		});
		expect(withDefaults.profileTypeDefaults.local.shell).toBe('/bin/zsh');
		expect(withDefaults.profileTypeDefaults.local.id).toBeUndefined();
		expect(withDefaults.profileTypeDefaults.ssh.sshPort).toBe(2222);
	});

	it('migrates legacy right-click settings and clamps new numeric fields', () => {
		const settings = normalizeTerminalSettings({
			rightClickPaste: false,
			fontWeight: 937,
			fontWeightBold: 33,
			minimumContrastRatio: 30,
		});

		expect(settings.rightClickAction).toBe('off');
		expect(settings.fontWeight).toBe(900);
		expect(settings.fontWeightBold).toBe(100);
		expect(settings.minimumContrastRatio).toBe(21);
	});

	it('builds an ssh launch preview from profile fields', () => {
		const profile = {
			...defaultTerminalSettings().profiles[0],
			kind: 'ssh' as const,
			sshHost: 'example.com',
			sshPort: 2222,
			sshUser: 'deploy',
			sshIdentityFile: '~/.ssh/id_ed25519',
			sshIdentityFiles: ['~/.ssh/id_ed25519'],
			sshExtraArgs: '-o ServerAliveInterval=30',
			sshRemoteCommand: '"cd /srv/app && ./start.sh"',
		};

		expect(buildTerminalProfileLaunchPreview(profile)).toBe(
			'ssh -tt -o ServerAliveInterval=30 -i ~/.ssh/id_ed25519 -p 2222 deploy@example.com cd /srv/app && ./start.sh'
		);
	});

	it('applies display presets without disturbing profile state', () => {
		const base = defaultTerminalSettings();
		const next = applyTerminalDisplayPreset(base, 'presentation');

		expect(next.fontSize).toBe(15);
		expect(next.fontWeight).toBe(500);
		expect(next.fontWeightBold).toBe(800);
		expect(next.minimumContrastRatio).toBe(7);
		expect(next.profiles).toEqual(base.profiles);
		expect(next.defaultProfileId).toBe(base.defaultProfileId);
	});

	it('counts env entries from multiline profile env text', () => {
		const profile = {
			...defaultTerminalSettings().profiles[0],
			env: 'NODE_ENV=dev\nEMPTY=\nINVALID\nAPI_URL=https://example.com',
		};

		expect(countTerminalProfileEnvEntries(profile)).toBe(3);
	});

	it('normalizes the extended terminal interaction settings', () => {
		const settings = normalizeTerminalSettings({
			rightClickAction: 'menu',
			pasteOnMiddleClick: true,
			bracketedPaste: false,
			warnOnMultilinePaste: false,
			trimWhitespaceOnPaste: false,
			bell: 'audible',
			autoOpen: false,
			restoreTabs: false,
		});

		expect(settings.rightClickAction).toBe('menu');
		expect(settings.pasteOnMiddleClick).toBe(true);
		expect(settings.bracketedPaste).toBe(false);
		expect(settings.warnOnMultilinePaste).toBe(false);
		expect(settings.trimWhitespaceOnPaste).toBe(false);
		expect(settings.bell).toBe('audible');
		expect(settings.autoOpen).toBe(false);
		expect(settings.restoreTabs).toBe(false);
	});

	it('uses Windows-style interaction defaults when the renderer platform is win32', () => {
		const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
		Object.defineProperty(globalThis, 'navigator', {
			value: {
				platform: 'Win32',
				userAgent: 'Windows',
			},
			configurable: true,
		});

		try {
			const settings = defaultTerminalSettings();
			expect(settings.rightClickAction).toBe('clipboard');
			expect(settings.copyOnSelect).toBe(true);
			expect(settings.pasteOnMiddleClick).toBe(false);
		} finally {
			if (previousNavigator) {
				Object.defineProperty(globalThis, 'navigator', previousNavigator);
			} else {
				delete (globalThis as { navigator?: unknown }).navigator;
			}
		}
	});

	it('keeps builtin default profile ids when normalizing settings', () => {
		const builtin = getBuiltinTerminalProfiles()[0];
		const settings = normalizeTerminalSettings({
			defaultProfileId: builtin.id,
		});

		expect(settings.defaultProfileId).toBe(builtin.id);
	});

	it('keeps dynamically detected builtin default profile ids when normalizing settings', () => {
		const settings = normalizeTerminalSettings({
			defaultProfileId: 'builtin:wsl-ubuntu-22-04',
		});

		expect(settings.defaultProfileId).toBe('builtin:wsl-ubuntu-22-04');
	});

	it('migrates a legacy single ssh identity file into the new list field', () => {
		const settings = normalizeTerminalSettings({
			profiles: [
				{
					...defaultTerminalSettings().profiles[0],
					id: 'profile-2',
					kind: 'ssh',
					sshIdentityFile: 'C:/Users/test/.ssh/id_ed25519',
				},
			],
		});

		expect(settings.profiles[0].sshIdentityFiles).toEqual(['C:/Users/test/.ssh/id_ed25519']);
	});

	it('duplicates builtin profiles into editable custom profiles', () => {
		const base = defaultTerminalSettings();
		const builtin = getBuiltinTerminalProfiles().find((profile) => profile.builtinKey === 'sshConnection');
		expect(builtin).toBeTruthy();

		const next = cloneTerminalProfile(base.profiles, builtin!);
		expect(next.id).not.toBe(builtin!.id);
		expect(next.builtinKey).toBeUndefined();
		expect(next.kind).toBe('ssh');
	});

	it('resolves builtin profiles alongside saved custom profiles', () => {
		const builtin = getBuiltinTerminalProfiles()[0];
		const resolved = resolveTerminalProfile(defaultTerminalSettings().profiles, builtin.id);
		expect(resolved?.id).toBe(builtin.id);
	});
});

describe('terminalSettings profileOrder', () => {
	/** 构造测试用自定义 profile（仅覆盖排序相关字段）。 */
	function makeCustomProfile(id: string, name: string, group = ''): TerminalProfile {
		return {
			...defaultTerminalSettings().profiles[0],
			id,
			name,
			group,
		};
	}

	it('orders profiles by the saved order table and appends unknown ids by default rules', () => {
		const customA = makeCustomProfile('a', 'Alpha', 'web');
		const customB = makeCustomProfile('b', 'Beta', 'web');
		const customC = makeCustomProfile('c', 'Gamma', 'ops');
		const builtin = getBuiltinTerminalProfiles()[0];
		const profiles = [customA, customB, customC, builtin];

		const ordered = sortTerminalProfilesByOrder(profiles, [builtin.id, 'c', 'b']);

		expect(ordered.map((profile) => profile.id)).toEqual([builtin.id, 'c', 'b', 'a']);
	});

	it('falls back to default ordering (builtin last, group/name alphabetical) with an empty order', () => {
		const customC = makeCustomProfile('c', 'Gamma', 'ops');
		const customA = makeCustomProfile('a', 'Alpha', 'web');
		const customB = makeCustomProfile('b', 'Beta', 'web');
		const builtin = getBuiltinTerminalProfiles()[0];

		const ordered = sortTerminalProfilesByOrder([customC, customA, builtin, customB], []);

		expect(ordered.map((profile) => profile.id)).toEqual(['c', 'a', 'b', builtin.id]);
	});

	it('ignores unknown ids and duplicated ids in the order table', () => {
		const customA = makeCustomProfile('a', 'Alpha');
		const customB = makeCustomProfile('b', 'Beta');

		const ordered = sortTerminalProfilesByOrder([customA, customB], ['a', 'ghost', 'a']);

		expect(ordered.map((profile) => profile.id)).toEqual(['a', 'b']);
	});

	it('reorders a group inside the order table by removing member ids then appending', () => {
		const order = ['a', 'x', 'b', 'y', 'c'];

		const next = applyTerminalProfileGroupReorder(order, ['a', 'b', 'c'], ['c', 'a', 'b']);

		expect(next).toEqual(['x', 'y', 'c', 'a', 'b']);
	});

	it('appends the group ids when they were never registered in the order table', () => {
		const next = applyTerminalProfileGroupReorder(['x', 'y'], ['m', 'n'], ['n', 'm']);

		expect(next).toEqual(['x', 'y', 'n', 'm']);
	});

	it('normalizes the persisted profileOrder by trimming, deduplicating and dropping invalid entries', () => {
		const settings = normalizeTerminalSettings({
			profileOrder: ['  a  ', '', 42, 'a', null, 'b'],
		});

		expect(settings.profileOrder).toEqual(['a', 'b']);
		expect(defaultTerminalSettings().profileOrder).toEqual([]);
	});
});

describe('applyWindowProjectPathToPayload', () => {
	it('fills the window project path as the default cwd when the profile has none', () => {
		const payload: Record<string, unknown> = {};

		expect(applyWindowProjectPathToPayload(payload, 'D:\\work\\proj')).toEqual({
			cwd: 'D:\\work\\proj',
		});
	});

	it('keeps the profile-configured cwd untouched', () => {
		const payload: Record<string, unknown> = { cwd: 'D:\\work\\other' };

		expect(applyWindowProjectPathToPayload(payload, 'D:\\work\\proj')).toEqual({
			cwd: 'D:\\work\\other',
		});
	});

	it('does not inject a local cwd into SSH sessions', () => {
		const payload: Record<string, unknown> = { shell: 'ssh.exe' };

		expect(applyWindowProjectPathToPayload(payload, 'D:\\work\\proj')).toEqual({
			shell: 'ssh.exe',
		});
	});

	it('leaves the payload untouched when no window project path is provided', () => {
		const payload: Record<string, unknown> = {};

		expect(applyWindowProjectPathToPayload(payload, '')).toEqual({});
	});
});
