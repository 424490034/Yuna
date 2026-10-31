/**
 * @jest-environment node
 */
// info 命令词法切分单测：重定向识别、引号/转义、操作符与区间替换
import {
	applyUrlShellReplacements,
	quoteUrlShellWord,
	tokenizeUrlShellCommand,
} from '../urlShellTokenizer';
import { UrlFsError } from '../types';

describe('tokenizeUrlShellCommand：词法切分', () => {
	it('识别普通词与三类重定向（保持原文区间）', () => {
		const tokens = tokenizeUrlShellCommand('echo hello > local://a.txt >> local://b.txt < local://c.txt');
		const kinds = tokens.map((token) => token.kind);
		expect(kinds).toEqual([
			'word',
			'word',
			'redirect',
			'word',
			'redirect',
			'word',
			'redirect',
			'word',
		]);
		const redirects = tokens.filter((token) => token.kind === 'redirect');
		expect(redirects.map((token) => token.mode)).toEqual(['out', 'append', 'in']);
		// info 区间与原文逐字一致
		const last = tokens[tokens.length - 1];
		expect('echo hello > local://a.txt >> local://b.txt < local://c.txt'.slice(last.start, last.end)).toBe(
			'local://c.txt',
		);
	});

	it('数字 fd 前缀并入重定向；fd 复制与 heredoc 归操作符', () => {
		const tokens = tokenizeUrlShellCommand('cmd 2> local://err.log 1>&2 <<EOF rest');
		const redirects = tokens.filter((token) => token.kind === 'redirect');
		expect(redirects).toHaveLength(1);
		expect(redirects[0].raw).toBe('2>');
		expect(redirects[0].mode).toBe('out');
		const operators = tokens.filter((token) => token.kind === 'operator').map((token) => token.raw);
		expect(operators).toEqual(['1>&', '<<']);
	});

	it('引号与转义：去引号值 + quoted 标记', () => {
		const tokens = tokenizeUrlShellCommand(`echo 'single' "dou\\"ble" pa\\ ss plain`);
		const words = tokens.filter((token) => token.kind === 'word');
		expect(words.map((token) => token.value)).toEqual(['echo', 'single', 'dou"ble', 'pa ss', 'plain']);
		expect(words.map((token) => token.quoted)).toEqual([false, true, true, true, false]);
	});

	it('复合操作符与换行归操作符；行尾注释被跳过但换行仍是分隔', () => {
		const tokens = tokenizeUrlShellCommand('a && b\n c | d ; e # 注释到行尾\nf');
		const operators = tokens.filter((token) => token.kind === 'operator').map((token) => token.raw);
		// info 注释本身不产 token；其后的换行仍是命令分隔符
		expect(operators).toEqual(['&&', '\n', '|', ';', '\n']);
		const words = tokens.filter((token) => token.kind === 'word').map((token) => token.value);
		expect(words).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
	});

	it('未闭合引号抛 EINVAL', () => {
		expect(() => tokenizeUrlShellCommand('echo "unterminated')).toThrow(UrlFsError);
		expect(() => tokenizeUrlShellCommand("echo 'unterminated")).toThrow(/Unterminated single quote/);
	});
});

describe('applyUrlShellReplacements：区间替换', () => {
	it('按区间拼装并保留未替换片段', () => {
		const command = 'cat local://a.txt | wc -l';
		// info 'local://a.txt' 区间 [4, 17)
		const out = applyUrlShellReplacements(command, [{ start: 4, end: 17, text: '/tmp/x.txt' }]);
		expect(out).toBe('cat /tmp/x.txt | wc -l');
	});

	it('多替换按位置排序生效', () => {
		const out = applyUrlShellReplacements('cat < local://a > local://b', [
			// info 'local://b' 区间 [18, 27)；'local://a' 区间 [6, 15)
			{ start: 18, end: 27, text: 'B' },
			{ start: 6, end: 15, text: 'A' },
		]);
		expect(out).toBe('cat < A > B');
	});
});

describe('quoteUrlShellWord：按 shell 族加引号', () => {
	it('安全字符集原样返回', () => {
		expect(quoteUrlShellWord('/tmp/dir/file.txt')).toBe('/tmp/dir/file.txt');
	});

	it('posix 族转义双引号/美元/反引号/反斜杠', () => {
		expect(quoteUrlShellWord('/tmp/a b')).toBe('"/tmp/a b"');
		expect(quoteUrlShellWord('/tmp/$x')).toBe('"/tmp/\\$x"');
		expect(quoteUrlShellWord('/tmp/a"b')).toBe('"/tmp/a\\"b"');
	});

	it('cmd 族只转义双引号', () => {
		expect(quoteUrlShellWord('/tmp/a b', 'cmd')).toBe('"/tmp/a b"');
		expect(quoteUrlShellWord('/tmp/$x', 'cmd')).toBe('"/tmp/$x"');
	});
});
