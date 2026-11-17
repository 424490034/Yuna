/**
 * @jest-environment node
 */
import { findSshConfigHostSpan, removeSshConfigHost, upsertSshConfigHost } from '../sshConfigWriterCore';

/** 带未知指令与混合格式的配置样例 */
const SAMPLE = [
	'# 顶部注释',
	'Host alpha',
	'  HostName old.example',
	'  User alice',
	'  ForwardAgent yes   # 未知指令保留',
	'  Port=2222',
	'',
	'Host beta',
	'  HostName beta.example',
	'',
].join('\n');

describe('upsertSshConfigHost 就地改写', () => {
	it('只改已知指令，保留注释、未知指令与分隔符风格', () => {
		const result = upsertSshConfigHost(SAMPLE, 'alpha', {
			hostName: 'new.example',
			port: 2200,
			identityFiles: ['~/.ssh/id_a', '~/.ssh/id_b'],
		});
		expect(result.changed).toBe(true);
		expect(result.created).toBe(false);
		expect(result.text).toContain('# 顶部注释');
		expect(result.text).toContain('HostName new.example');
		expect(result.text).toContain('User alice');
		expect(result.text).toContain('ForwardAgent yes   # 未知指令保留');
		expect(result.text).toContain('Port=2200');
		expect(result.text).toContain('HostName beta.example');
		// info 身份文件按补丁顺序插入块内，且不落在下一个 Host 之后
		const alphaPart = result.text.split('Host beta')[0]!;
		expect(alphaPart.indexOf('IdentityFile ~/.ssh/id_a')).toBeLessThan(
			alphaPart.indexOf('IdentityFile ~/.ssh/id_b')
		);
	});

	it('值未变化时返回 changed=false', () => {
		const result = upsertSshConfigHost(SAMPLE, 'alpha', { hostName: 'old.example', user: 'alice' });
		expect(result.changed).toBe(false);
		expect(result.text).toBe(SAMPLE);
	});

	it('新增 Host 追加块并保留原文本', () => {
		const result = upsertSshConfigHost(SAMPLE, 'gamma', {
			hostName: 'gamma.example',
			user: 'bob',
			port: 2244,
			proxyJump: 'jump.example',
		});
		expect(result.created).toBe(true);
		expect(result.text.startsWith(SAMPLE)).toBe(true);
		expect(result.text).toContain('Host gamma');
		expect(result.text).toContain('HostName gamma.example');
		expect(result.text).toContain('ProxyJump jump.example');
	});

	it('空补丁删除对应已知指令但保留未知指令', () => {
		const result = upsertSshConfigHost(SAMPLE, 'alpha', { identityFiles: [] });
		expect(result.text).toContain('ForwardAgent yes');
		expect(result.text).not.toContain('IdentityFile');
	});

	it('拒绝非法 Host 名', () => {
		expect(() => upsertSshConfigHost(SAMPLE, 'bad host', { hostName: 'x' })).toThrow(/Host/);
		expect(() => upsertSshConfigHost(SAMPLE, '', { hostName: 'x' })).toThrow(/Host/);
	});
});

describe('removeSshConfigHost', () => {
	it('删除目标块并保留其他块与注释', () => {
		const result = removeSshConfigHost(SAMPLE, 'alpha');
		expect(result.changed).toBe(true);
		expect(result.text).not.toContain('Host alpha');
		expect(result.text).not.toContain('ForwardAgent');
		expect(result.text).toContain('# 顶部注释');
		expect(result.text).toContain('Host beta');
		expect(result.text).toContain('HostName beta.example');
	});

	it('目标不存在时 changed=false', () => {
		const result = removeSshConfigHost(SAMPLE, 'missing');
		expect(result.changed).toBe(false);
		expect(result.text).toBe(SAMPLE);
	});
});

describe('findSshConfigHostSpan', () => {
	it('按精确模式定位块范围并跳过 Match 块', () => {
		const text = ['Match host x', '  User m', 'Host alpha beta', '  User u'].join('\n');
		expect(findSshConfigHostSpan(text, 'beta')).toEqual({ start: 2, end: 4, patterns: ['alpha', 'beta'] });
		expect(findSshConfigHostSpan(text, 'x')).toBeNull();
	});
});
