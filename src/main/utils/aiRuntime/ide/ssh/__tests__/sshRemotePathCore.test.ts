/**
 * @jest-environment node
 */
import {
	joinSshRemotePath,
	normalizeSshRemotePath,
	resolveSshHomeRelativePath,
} from '../sshRemotePathCore';

describe('normalizeSshRemotePath', () => {
	it('统一分隔符并消除 . 与 ..，始终以 / 开头', () => {
		expect(normalizeSshRemotePath('a\\b/../c')).toBe('/a/c');
		expect(normalizeSshRemotePath('//a//b/')).toBe('/a/b');
		expect(normalizeSshRemotePath('')).toBe('/');
		expect(normalizeSshRemotePath('/../..')).toBe('/');
	});
});

describe('joinSshRemotePath', () => {
	it('拼接父子路径并保持绝对形态', () => {
		expect(joinSshRemotePath('/var/app', 'logs')).toBe('/var/app/logs');
		expect(joinSshRemotePath('/var/app', '/logs')).toBe('/var/app/logs');
		expect(joinSshRemotePath('/', 'a')).toBe('/a');
	});
});

describe('resolveSshHomeRelativePath', () => {
	it('HOME 内路径正常展开', () => {
		expect(resolveSshHomeRelativePath('/home/deploy', '/notes/todo.md')).toEqual({
			ok: true,
			path: '/home/deploy/notes/todo.md',
		});
		expect(resolveSshHomeRelativePath('/home/deploy', '')).toEqual({ ok: true, path: '/home/deploy' });
	});

	it('上跳越出 HOME 时明确拒绝', () => {
		expect(resolveSshHomeRelativePath('/home/deploy', '/../../etc/passwd')).toEqual({
			ok: false,
			reason: 'escapes-home',
		});
		expect(resolveSshHomeRelativePath('/home/deploy', '/../other')).toEqual({
			ok: false,
			reason: 'escapes-home',
		});
	});

	it('HOME 非法时拒绝', () => {
		expect(resolveSshHomeRelativePath('home/deploy', '/x')).toEqual({ ok: false, reason: 'invalid-home' });
		expect(resolveSshHomeRelativePath('/home/de\u0000ploy', '/x')).toEqual({
			ok: false,
			reason: 'invalid-home',
		});
	});
});
