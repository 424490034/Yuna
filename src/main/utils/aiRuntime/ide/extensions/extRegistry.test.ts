/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	createEmptyRegistry,
	listEntries,
	readRegistry,
	registryEntryOf,
	removeEntry,
	upsertEntry,
	writeRegistry,
} from './extRegistry';
import type { ExtRegistryEntry } from './extRegistry';

/** 构造一条合法注册表项（可覆写字段） */
function entryOf(overrides: Partial<ExtRegistryEntry> = {}): ExtRegistryEntry {
	return {
		id: 'demo.demo-ext',
		version: '1.2.3',
		source: 'open-vsx',
		enabled: true,
		status: 'installed',
		installPath: '/tmp/extensions/demo.demo-ext/1.2.3',
		installedAt: 1_700_000_000_000,
		...overrides,
	};
}

describe('readRegistry', () => {
	let workDir = '';
	let filePath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-registry-'));
		filePath = path.join(workDir, 'extensions.json');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('文件缺失时回落空白注册表', async () => {
		await expect(readRegistry(filePath)).resolves.toEqual(createEmptyRegistry());
	});

	it('内容不是合法 JSON 时回落空白注册表', async () => {
		await fsp.writeFile(filePath, '{ not json', 'utf-8');
		await expect(readRegistry(filePath)).resolves.toEqual(createEmptyRegistry());
	});

	it('根节点不是对象或 extensions 不是对象时回落空白注册表', async () => {
		await fsp.writeFile(filePath, '["oops"]', 'utf-8');
		await expect(readRegistry(filePath)).resolves.toEqual(createEmptyRegistry());

		await fsp.writeFile(filePath, JSON.stringify({ version: 1, extensions: 'oops' }), 'utf-8');
		await expect(readRegistry(filePath)).resolves.toEqual(createEmptyRegistry());
	});

	it('读回合法条目', async () => {
		const entry = entryOf();
		await fsp.writeFile(filePath, JSON.stringify({ version: 1, extensions: { [entry.id]: entry } }), 'utf-8');
		const state = await readRegistry(filePath);
		expect(state.extensions[entry.id]).toEqual(entry);
	});

	it('过滤结构非法的条目（缺 id / id 与键不一致 / 状态非法），保留合法条目', async () => {
		const good = entryOf();
		await fsp.writeFile(
			filePath,
			JSON.stringify({
				version: 1,
				extensions: {
					[good.id]: good,
					'missing-id': { version: '1.0.0', source: 'vsix', enabled: true, status: 'installed', installPath: '/x' },
					'mismatched': entryOf({ id: 'other.id' }),
					'bad-status': entryOf({ id: 'bad-status', status: 'unknown' as never }),
					'bad-source': entryOf({ id: 'bad-source', source: 'ftp' as never }),
					'not-object': 'oops',
				},
			}),
			'utf-8'
		);
		const state = await readRegistry(filePath);
		expect(Object.keys(state.extensions)).toEqual([good.id]);
		expect(state.extensions[good.id]).toEqual(good);
	});
});

describe('writeRegistry', () => {
	let workDir = '';
	let filePath = '';

	beforeEach(async () => {
		workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ext-registry-write-'));
		filePath = path.join(workDir, 'nested', 'extensions.json');
	});

	afterEach(async () => {
		await fsp.rm(workDir, { recursive: true, force: true });
	});

	it('自动建目录并原子写入（目录内不残留临时文件）', async () => {
		const entry = entryOf();
		await writeRegistry(filePath, upsertEntry(createEmptyRegistry(), entry));

		await expect(readRegistry(filePath)).resolves.toMatchObject({ extensions: { [entry.id]: entry } });
		const files = await fsp.readdir(path.dirname(filePath));
		expect(files).toEqual(['extensions.json']);
	});
});

describe('注册表条目操作（纯函数）', () => {
	it('upsertEntry 新增与更新均返回新对象（不改入参）', () => {
		const base = createEmptyRegistry();
		const first = upsertEntry(base, entryOf());
		expect(base.extensions).toEqual({});
		expect(Object.keys(first.extensions)).toEqual(['demo.demo-ext']);

		const second = upsertEntry(first, entryOf({ version: '2.0.0', status: 'disabled', enabled: false }));
		expect(first.extensions['demo.demo-ext']!.version).toBe('1.2.3');
		expect(second.extensions['demo.demo-ext']).toMatchObject({
			version: '2.0.0',
			status: 'disabled',
			enabled: false,
		});
	});

	it('removeEntry 移除指定条目并返回新对象', () => {
		const state = upsertEntry(createEmptyRegistry(), entryOf());
		const next = removeEntry(state, 'demo.demo-ext');
		expect(next.extensions).toEqual({});
		expect(Object.keys(state.extensions)).toEqual(['demo.demo-ext']);
	});

	it('registryEntryOf 未登记时返回 undefined', () => {
		expect(registryEntryOf(createEmptyRegistry(), 'demo.demo-ext')).toBeUndefined();
		expect(registryEntryOf(upsertEntry(createEmptyRegistry(), entryOf()), 'demo.demo-ext')).toMatchObject({
			version: '1.2.3',
		});
	});

	it('listEntries 按 id 升序返回全部条目', () => {
		let state = upsertEntry(createEmptyRegistry(), entryOf({ id: 'b.b' }));
		state = upsertEntry(state, entryOf({ id: 'a.a' }));
		expect(listEntries(state).map((entry) => entry.id)).toEqual(['a.a', 'b.b']);
	});
});
