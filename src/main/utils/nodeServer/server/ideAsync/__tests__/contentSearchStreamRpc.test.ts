/**
 * contentSearchRpc 流式搜索通道测试：SSE 事件序列、增量分组、取消与回退。
 *
 * 覆盖流式改造的三个关键面：
 * - contentSearchStream 逐事件回传（file-start → match* → root-done → done），命中先到先推
 * - total/truncated 语义与聚合版一致（上下文行不计入；done 为终态）
 * - 非 SSE 环境（responseBody 无 writeHead）回退聚合 JSON，功能不中断
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ServerResponse } from 'http';

// info 必须先于依赖链执行（undici 7 需要 MessagePort 全局）
import './helpers/messagePortPolyfill';

import contentSearchRpc from '../contentSearchRpc';
import { workspaceStore } from '../workspaceSnapshot';
import { registerWindowRoot, unregisterWindowRoot } from '../workspaceWindowRoots';
import { StoreStorageKey } from '../../../../../consts';

type Props = Parameters<typeof contentSearchRpc>[0];

/** 主项目临时根 */
let mainRoot = '';

/** 构造 RPC 入参（responseBody 由用例注入） */
function makeProps(action: string, args: unknown[], res?: ServerResponse): Props {
	return {
		requestBody: { body: { action, args, yunaWinId: 'win-search-stream' } },
		responseBody: res,
	} as unknown as Props;
}

/** 收集 SSE 写出的伪 ServerResponse（记录头与事件块，支持 close 监听） */
function makeMockRes(): { res: ServerResponse; written: string[]; headers: Record<string, unknown>; close: () => void } {
	const written: string[] = [];
	const headers: Record<string, unknown> = {};
	const closeListeners: Array<() => void> = [];
	const res = {
		writeHead: (code: number, h: Record<string, unknown>) => {
			headers.code = code;
			Object.assign(headers, h);
		},
		write: (chunk: string) => {
			written.push(chunk);
			return true;
		},
		end: () => {
			(res as unknown as { writableEnded: boolean }).writableEnded = true;
		},
		on: (event: string, cb: () => void) => {
			if (event === 'close') {
				closeListeners.push(cb);
			}
			return res;
		},
		writableEnded: false,
		close: () => closeListeners.forEach((cb) => cb()),
	} as unknown as ServerResponse & { written: string[]; headers: Record<string, unknown>; close: () => void };
	return { res, written, headers, close: () => closeListeners.forEach((cb) => cb()) };
}

/** 解析 SSE 事件块为事件对象列表 */
function parseSseEvents(written: string[]): Array<Record<string, unknown>> {
	const events: Array<Record<string, unknown>> = [];
	for (const block of written.join('').split('\n\n')) {
		const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
		if (!dataLine) {
			continue;
		}
		events.push(JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>);
	}
	return events;
}

beforeAll(() => {
	const base = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'content-search-stream-'));
	mainRoot = path.join(base, 'main-project');
	fs.mkdirSync(path.join(mainRoot, 'src'), { recursive: true });
	fs.writeFileSync(path.join(mainRoot, 'src', 'a.ts'), 'export const needle = 1;\nneedle twice\n');
	fs.writeFileSync(path.join(mainRoot, 'b.txt'), 'needle here\n');
	fs.writeFileSync(path.join(mainRoot, 'ctx.txt'), 'plain line 1\nhas needle line\nplain line 3\n');
	// info 高频命中文件：用独立词避免污染其它用例，验证批量写出下事件完整、done 仍为终态
	fs.writeFileSync(path.join(mainRoot, 'many.ts'), Array.from({ length: 200 }, (_, i) => `const zebra${i} = ${i};`).join('\n'));
	workspaceStore.set(StoreStorageKey.IdeYunaWorkspaceStore, {
		root: mainRoot,
		recents: [mainRoot],
		refsByProject: {},
	});
	registerWindowRoot('win-search-stream', mainRoot);
});

afterAll(() => {
	unregisterWindowRoot('win-search-stream');
	workspaceStore.delete(StoreStorageKey.IdeYunaWorkspaceStore);
	fs.rmSync(path.dirname(mainRoot), { recursive: true, force: true });
});

describe('contentSearchStream 流式搜索通道', () => {
	it('SSE 头正确且事件序列为 match* → root-done → done（终态）', async () => {
		const { res, written, headers } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', include: ['*.ts'] }], res));
		expect(headers.code).toBe(200);
		expect(headers['Content-Type']).toBe('text/event-stream');
		const events = parseSseEvents(written);
		const types = events.map((e) => e.type);
		// info done 必须是最后一个事件（终态语义）
		expect(types[types.length - 1]).toBe('done');
		expect(types).toContain('match');
		expect(types).toContain('root-done');
		// info include *.ts 过滤后只应有 src/a.ts 的命中
		const matchEvents = events.filter((e) => e.type === 'match');
		expect(matchEvents.length).toBeGreaterThan(0);
		for (const m of matchEvents) {
			expect(m.rel).toBe('src/a.ts');
		}
	});

	it('同文件多条命中先发一次 file-start，match 逐条追加', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', include: ['a.ts'] }], res));
		const events = parseSseEvents(written);
		const fileStarts = events.filter((e) => e.type === 'file-start');
		const matches = events.filter((e) => e.type === 'match');
		expect(fileStarts).toHaveLength(1);
		expect((fileStarts[0] as { rel: string }).rel).toBe('src/a.ts');
		// info a.ts 内容有两行命中（第一行 1 次 + 第二行 1 次）
		expect(matches).toHaveLength(2);
	});

	it('done.total 按行内命中区间计数且为终态权威值', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle' }], res));
		const events = parseSseEvents(written);
		const done = events.find((e) => e.type === 'done') as { total: number; truncated: boolean };
		// b.txt 1 次 + a.ts 2 次 + ctx.txt 1 次
		expect(done.total).toBe(4);
		expect(done.truncated).toBe(false);
	});

	it('上下文行事件不计入 done.total', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', include: ['ctx.txt'], contextLines: 1 }], res));
		const events = parseSseEvents(written);
		const done = events.find((e) => e.type === 'done') as { total: number };
		// info ctx.txt 只有第 2 行命中：计数 1，上下文行不计
		expect(done.total).toBe(1);
		// info 上下文行作为 isContext match 事件推送（渲染层展示但不计数）
		const contextMatches = events.filter((e) => e.type === 'match' && (e.match as { isContext?: boolean }).isContext);
		expect(contextMatches.length).toBeGreaterThan(0);
	});

	it('maxResults 截断后 done.truncated 为 true', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', maxResults: 1 }], res));
		const events = parseSseEvents(written);
		const done = events.find((e) => e.type === 'done') as { total: number; truncated: boolean };
		expect(done.truncated).toBe(true);
		expect(done.total).toBe(1);
	});

	it('空查询直接 done（total 0）且不 spawn rg', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: '' }], res));
		const events = parseSseEvents(written);
		expect(events).toEqual([{ type: 'done', total: 0, truncated: false }]);
	});

	it('目录范围指向不存在的根：error + done（no-searchable-root）', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', dirScope: { rootKey: '不存在' } }], res));
		const events = parseSseEvents(written);
		expect(events[0]).toEqual({ type: 'error', rootKey: '', message: 'no-searchable-root' });
		expect(events[events.length - 1]?.type).toBe('done');
	});

	it('高频命中批量写出：事件完整回传且 done 仍为终态', async () => {
		const { res, written } = makeMockRes();
		await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'zebra', include: ['many.ts'] }], res));
		const events = parseSseEvents(written);
		const matches = events.filter((e) => e.type === 'match');
		// info 200 行全部命中，批量窗口不得丢事件
		expect(matches).toHaveLength(200);
		expect(events[events.length - 1]?.type).toBe('done');
		// info 批量写：物理 write 次数显著小于事件数（避免逐条写风暴）
		expect(written.length).toBeLessThan(matches.length);
	});

	it('非 SSE 环境（responseBody 无 writeHead）回退聚合 JSON', async () => {
		// info responseBody 为 undefined（异常注册路径）时必须回退聚合结果而非崩溃
		const r = (await contentSearchRpc(makeProps('contentSearchStream', [{ query: 'needle', include: ['b.txt'] }]))) as {
			ok?: boolean;
			groups?: Array<{ rel: string; matches: unknown[] }>;
			total?: number;
		};
		expect(r.ok).toBe(true);
		expect(r.groups).toHaveLength(1);
		expect(r.groups?.[0]?.rel).toBe('b.txt');
		expect(r.total).toBe(1);
	});
});
