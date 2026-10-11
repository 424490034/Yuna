/**
 * shellIntegrationOscCodec 单测：转义还原、K=V 解析、终结符推导与提示符 SGR 清洗。
 */
import {
	deserializeOsc633Message,
	derivePromptTerminator,
	parseKeyValueAssignment,
	sanitizeCwd,
	splitOsc633,
	stripSgrFromPrompt,
} from '../shellIntegrationOscCodec';

describe('cwd 清洗', () => {
	it('Windows 平台盘符大写，其它平台保持原样', () => {
		expect(sanitizeCwd('d:/repo', 'win32')).toBe('D:/repo');
		expect(sanitizeCwd('d:/repo', 'linux')).toBe('d:/repo');
		expect(sanitizeCwd('d:/repo', 'darwin')).toBe('d:/repo');
	});

	it('剥除外层成对引号后再判定盘符', () => {
		expect(sanitizeCwd('"d:/repo"', 'win32')).toBe('D:/repo');
		expect(sanitizeCwd("'d:/repo'", 'win32')).toBe('D:/repo');
	});

	it('全局 process 缺失时仍按传入平台工作（渲染层回归）', () => {
		// 渲染层无 Node 全局 process，缺失进程平台时必须只依赖显式入参而不抛错
		const holder = globalThis as { process?: unknown };
		const original = holder.process;
		let win32Result = '';
		let linuxResult = '';
		holder.process = undefined;
		try {
			win32Result = sanitizeCwd('d:/repo', 'win32');
			linuxResult = sanitizeCwd('d:/repo', 'linux');
		} finally {
			holder.process = original;
		}
		expect(win32Result).toBe('D:/repo');
		expect(linuxResult).toBe('d:/repo');
	});
});

describe('OSC 633 还原', () => {
	it('\\x3b → 分号、\\\\ → 反斜杠、非法 \\xZZ 保持原样、大小写不敏感', () => {
		expect(deserializeOsc633Message('\\x3b')).toBe(';');
		expect(deserializeOsc633Message('\\\\')).toBe('\\');
		expect(deserializeOsc633Message('\\xZZ')).toBe('\\xZZ');
		// info 大小写不敏感
		expect(deserializeOsc633Message('\\X41')).toBe('A');
	});

	it('完整转义载荷还原：命令含分号/引号/换行', () => {
		// info 序列化侧由 shell 脚本按协议转义，此处以已知载荷验证还原正确性
		expect(deserializeOsc633Message('git commit -m \\x22fix\\x3bok\\x22')).toBe('git commit -m "fix;ok"');
		// info 协议仅支持两位十六进制（码位 ≤ 0xFF）；中文等字符不经转义直传
		expect(deserializeOsc633Message('\\x41\\x42\\x43')).toBe('ABC');
		expect(deserializeOsc633Message('line1\\x0aline2')).toBe('line1\nline2');
	});
});

describe('OSC 633 载荷切分与 K=V 解析', () => {
	it('按首个分号切分命令码与参数', () => {
		expect(splitOsc633('A')).toEqual({ command: 'A', args: [] });
		expect(splitOsc633('D;0')).toEqual({ command: 'D', args: ['0'] });
		expect(splitOsc633('E;ls;nonce-1')).toEqual({ command: 'E', args: ['ls', 'nonce-1'] });
	});

	it('K=V：按首个等号切分，无等号时 value 为 undefined', () => {
		expect(parseKeyValueAssignment('Cwd=d:/repo')).toEqual({ key: 'Cwd', value: 'd:/repo' });
		expect(parseKeyValueAssignment('Cwd=')).toEqual({ key: 'Cwd', value: '' });
		expect(parseKeyValueAssignment('IsWindows')).toEqual({ key: 'IsWindows', value: undefined });
	});
});

describe('提示符终结符推导', () => {
	it('单字符行（trim 后长度 1）返回未 trim 整行', () => {
		expect(derivePromptTerminator('$ ')).toBe('$ ');
		expect(derivePromptTerminator('❯')).toBe('❯');
	});

	it('多字符行自最后一个空格起截取（含前导空格）', () => {
		expect(derivePromptTerminator('me@host ❯')).toBe(' ❯');
		expect(derivePromptTerminator('PS C:\\repo> ')).toBe(' ');
	});

	it('多行提示符只取最后一行', () => {
		expect(derivePromptTerminator('line1\n$ ')).toBe('$ ');
	});

	it('空串返回 undefined', () => {
		expect(derivePromptTerminator('')).toBeUndefined();
	});
});

describe('提示符 SGR 清洗', () => {
	it('SGR 清洗只去颜色转义', () => {
		expect(stripSgrFromPrompt('\x1b[32mPS>\x1b[0m ')).toBe('PS> ');
		expect(stripSgrFromPrompt('$ ')).toBe('$ ');
	});
});
