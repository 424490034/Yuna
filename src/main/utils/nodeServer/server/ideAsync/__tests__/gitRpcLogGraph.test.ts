/**
 * parseLogGraphStdout：git log --shortstat 输出解析（记录分隔/字段分隔/统计行剥离）。
 * 回归锁：shortstat 行尾恒带换行（JS 的 $ 不在末尾 \n 前匹配），正则必须容忍该换行，
 * 否则 body 残留统计行（复制提交信息带 diffstat）且 statistics 恒为空（悬停统计丢失）。
 */

import { parseLogGraphStdout } from '../gitRpcReadActions';

/** 按 logGraph 的 format 拼一条记录（\x1e 起始 + 7 字段 \x1f 分隔） */
function record(fields: {
	hash?: string;
	parents?: string;
	author?: string;
	at?: number;
	subject?: string;
	refs?: string;
	body?: string;
}): string {
	const parts = [
		fields.hash ?? 'h1',
		fields.parents ?? '',
		fields.author ?? 'tester',
		String(fields.at ?? 1700000000),
		fields.subject ?? 'subject',
		fields.refs ?? '',
		fields.body ?? '',
	];
	return `\x1e${parts.join('\x1f')}`;
}

describe('parseLogGraphStdout', () => {
	it('剥离行尾换行的 shortstat：body 不含统计行且 statistics 正确解析', () => {
		const stdout = record({
			subject: 'fix: bug',
			// info 真实输出：空正文时 format 尾部换行 + shortstat 行 + 结尾换行
			body: '\n\n 3 files changed, 29 insertions(+), 56 deletions(-)\n',
		});
		const commits = parseLogGraphStdout(stdout);
		expect(commits).toHaveLength(1);
		expect(commits[0]!.subject).toBe('fix: bug');
		expect(commits[0]!.body).toBe('');
		expect(commits[0]!.statistics).toEqual({ files: 3, insertions: 29, deletions: 56 });
	});

	it('正文 + shortstat：正文保留换行且统计行被剥离', () => {
		const stdout = record({
			subject: 'feat: add',
			body: 'details line 1\n\nline 2\n 1 file changed, 2 insertions(+)\n',
		});
		const commits = parseLogGraphStdout(stdout);
		expect(commits).toHaveLength(1);
		expect(commits[0]!.body).toBe('details line 1\n\nline 2');
		expect(commits[0]!.statistics).toEqual({ files: 1, insertions: 2, deletions: 0 });
	});

	it('合并提交无 shortstat：body 原样保留且 statistics 为空', () => {
		const stdout = record({ subject: 'Merge branch', body: '\n' });
		const commits = parseLogGraphStdout(stdout);
		expect(commits).toHaveLength(1);
		expect(commits[0]!.body).toBe('');
		expect(commits[0]!.statistics).toBeUndefined();
	});

	it('多条记录按 \\x1e 切分并跳过空记录', () => {
		const stdout = `${record({ hash: 'h1', subject: 'first', body: '\n 1 file changed, 1 insertion(+)\n' })}${record({
			hash: 'h2',
			subject: 'second',
			body: '\n',
		})}`;
		const commits = parseLogGraphStdout(stdout);
		expect(commits.map((c) => c.hash)).toEqual(['h1', 'h2']);
		expect(commits[0]!.statistics).toEqual({ files: 1, insertions: 1, deletions: 0 });
	});

	it('CRLF 结尾的 shortstat 同样被剥离', () => {
		const stdout = record({ subject: 'chore: win', body: '\r\n 2 files changed, 10 deletions(-)\r\n' });
		const commits = parseLogGraphStdout(stdout);
		expect(commits).toHaveLength(1);
		expect(commits[0]!.body).toBe('');
		expect(commits[0]!.statistics).toEqual({ files: 2, insertions: 0, deletions: 10 });
	});

	it('无 hash 的空输入返回空数组', () => {
		expect(parseLogGraphStdout('')).toEqual([]);
	});
});
