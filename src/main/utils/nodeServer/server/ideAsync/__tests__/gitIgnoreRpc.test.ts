/**
 * gitIgnoreRpc 单测：向仓库根 .gitignore 追加路径的创建/换行补齐/转义/去重行为。
 */

import path from 'node:path';
import { gitIgnoreRpcHandlers } from '../gitIgnoreRpc';
import { isExtendedGitAction } from '../gitOpsRegistry';
import type { GitActionContext } from '../gitActionKit';

jest.mock('node:fs/promises', () => ({
	__esModule: true,
	default: { readFile: jest.fn(), writeFile: jest.fn() },
}));

const readFileMock = (jest.requireMock('node:fs/promises') as { default: { readFile: jest.Mock } }).default.readFile;
const writeFileMock = (jest.requireMock('node:fs/promises') as { default: { writeFile: jest.Mock } }).default.writeFile;

/** action 执行上下文（主根仓库） */
const ctx: GitActionContext = { cwd: 'D:/repo', topLevel: 'D:/repo', rootKey: 'main' };

/** 目标 .gitignore 绝对路径（与实现同口径解析） */
const ignorePath = path.resolve('D:/repo', '.gitignore');

/** 取处理器（缺失直接报错） */
function handler(action: string): (ctx: GitActionContext, args: unknown[]) => Promise<unknown> {
	const fn = gitIgnoreRpcHandlers[action];
	if (!fn) {
		throw new Error(`missing handler ${action}`);
	}
	return fn;
}

/** 以 options + 末位 rootKey 形状调用处理器 */
function call(opts?: Record<string, unknown>): Promise<unknown> {
	return handler('git:addToGitignore')(ctx, opts === undefined ? ['main'] : [opts, 'main']);
}

beforeEach(() => {
	readFileMock.mockReset();
	writeFileMock.mockReset();
	// info 缺省按文件不存在处理（触发创建分支）
	readFileMock.mockRejectedValue(new Error('ENOENT'));
	writeFileMock.mockResolvedValue(undefined);
});

describe('git:addToGitignore', () => {
	it('注册到扩展 action 注册表', () => {
		expect(isExtendedGitAction('git:addToGitignore')).toBe(true);
	});

	it('.gitignore 不存在时创建并追加单条', async () => {
		const resp = await call({ rels: ['a.txt'] });

		expect(resp).toEqual({ ok: true });
		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'a.txt\n', 'utf8');
	});

	it('已有文件末行非空时先补换行再追加', async () => {
		readFileMock.mockResolvedValue('node_modules');

		await call({ rels: ['dist'] });

		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'node_modules\ndist\n', 'utf8');
	});

	it('已有文件末尾已有换行时不重复补换行', async () => {
		readFileMock.mockResolvedValue('node_modules\n');

		await call({ rels: ['dist'] });

		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'node_modules\ndist\n', 'utf8');
	});

	it('反斜杠路径归一为正斜杠', async () => {
		await call({ rels: ['src\\gen\\a.ts'] });

		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'src/gen/a.ts\n', 'utf8');
	});

	it('方括号转义防止 glob 误读', async () => {
		await call({ rels: ['a[1].txt'] });

		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'a\\[1].txt\n', 'utf8');
	});

	it('已存在整行（转义形态）时跳过不写', async () => {
		readFileMock.mockResolvedValue('a\\[1].txt\n');

		const resp = await call({ rels: ['a[1].txt'] });

		expect(resp).toEqual({ ok: true });
		expect(writeFileMock).not.toHaveBeenCalled();
	});

	it('已存在整行（原文形态）时跳过不写', async () => {
		readFileMock.mockResolvedValue('plain.txt\n');

		const resp = await call({ rels: ['plain.txt'] });

		expect(resp).toEqual({ ok: true });
		expect(writeFileMock).not.toHaveBeenCalled();
	});

	it('批量追加保持顺序且跳过已存在条目', async () => {
		readFileMock.mockResolvedValue('b.txt');

		await call({ rels: ['b.txt', 'c.txt', 'd.txt'] });

		expect(writeFileMock).toHaveBeenCalledWith(ignorePath, 'b.txt\nc.txt\nd.txt\n', 'utf8');
	});

	it('空 rels 直接成功且不写文件', async () => {
		const resp = await call({ rels: [] });

		expect(resp).toEqual({ ok: true });
		expect(writeFileMock).not.toHaveBeenCalled();
	});

	it('非法路径拒绝请求', async () => {
		await expect(call({ rels: ['../evil'] })).rejects.toThrow('Invalid path');
		expect(writeFileMock).not.toHaveBeenCalled();
	});
});
