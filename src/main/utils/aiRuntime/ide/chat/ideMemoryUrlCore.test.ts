import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	IdeMemoryUrlHandler,
	setMemoryUrlProvider,
	setMemorySessionRegistry,
	type MnemopiMemoryHit,
} from './ideMemoryUrlCore';
import type { ResolveContext } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

/** 构造 mnemopi 命中（行字段覆盖；bank/store 默认） */
function makeHit(rowOverrides: Partial<MnemopiMemoryHit['row']> = {}): MnemopiMemoryHit {
	return {
		bank: 'bank-1',
		store: 'sqlite',
		row: { id: 'rec-1', content: '记忆正文', ...rowOverrides },
	};
}

/** 建带记忆摘要的工作区 */
function makeWorkspace(summary: string): string {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mem-bind-'));
	const memoryRoot = path.join(dir, '.yuna', 'memory');
	fs.mkdirSync(memoryRoot, { recursive: true });
	fs.writeFileSync(path.join(memoryRoot, 'memory_summary.md'), summary, 'utf8');
	return dir;
}

describe('IdeMemoryUrlHandler 多后端寻址', () => {
	let dir = '';

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-memory-url-'));
	});

	afterEach(() => {
		setMemoryUrlProvider(undefined);
		setMemorySessionRegistry(undefined);
		fs.rmSync(dir, { recursive: true, force: true });
	});

	it('非 local 后端读 memory://root 拒绝（后端感知指引含 recall 提示）', async () => {
		setMemoryUrlProvider({ backendId: () => 'mnemopi' });
		const handler = new IdeMemoryUrlHandler();
		await expect(handler.resolve(parseInternalUrl('memory://root'), { cwd: dir } as ResolveContext)).rejects.toThrow(
			/mnemopi[\s\S]*recall/,
		);
	});

	it('mnemopi <id> 命中渲染 YAML 元数据头（文档形态）', async () => {
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			findById: async (_cwd, id) =>
				id === 'rec-1'
					? makeHit({
							content: '记忆正文',
							memory_type: 'episodic',
							timestamp: '2026-10-01T00:00:00Z',
							importance: 0.8,
							metadata: { topic: 'design' },
						})
					: undefined,
		});
		const handler = new IdeMemoryUrlHandler();
		const resource = await handler.resolve(parseInternalUrl('memory://rec-1'), { cwd: dir } as ResolveContext);
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.shape).toBeUndefined();
		expect(resource.content).toContain('---\nid: rec-1\nbank: bank-1\nstore: sqlite\n');
		expect(resource.content).toContain('memory_type: episodic');
		expect(resource.content).toContain('importance: 0.8');
		expect(resource.content).toContain('metadata: {"topic":"design"}');
		expect(resource.content.endsWith('记忆正文')).toBe(true);
	});

	it('hindsight 返回纠正指引（检索工具导向）', async () => {
		setMemoryUrlProvider({ backendId: () => 'hindsight' });
		const handler = new IdeMemoryUrlHandler();
		await expect(
			handler.resolve(parseInternalUrl('memory://rec-1'), { cwd: dir } as ResolveContext),
		).rejects.toThrow(/hindsight[\s\S]*recall/);
	});

	it('complete：local 给 root 与文件名；mnemopi 给 <memory-id> 占位与 id 候选', async () => {
		const localDir = makeWorkspace('摘要');
		try {
			setMemoryUrlProvider({ backendId: () => 'local' });
			const handler = new IdeMemoryUrlHandler();
			const localOptions = await handler.complete(undefined, { cwd: localDir } as ResolveContext);
			expect(localOptions.map((option) => option.value)).toContain('root');
			expect(localOptions.map((option) => option.value)).toContain('memory_summary.md');
		} finally {
			fs.rmSync(localDir, { recursive: true, force: true });
		}
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			listIds: async () => ['a', 'b'],
		});
		const handler = new IdeMemoryUrlHandler();
		const options = await handler.complete(undefined, { cwd: dir } as ResolveContext);
		const values = options.map((option) => option.value);
		expect(values).toContain('<memory-id>');
		expect(values).toEqual(expect.arrayContaining(['a', 'b']));
	});

	it('local 默认：memory://root/<path> 读文件', async () => {
		const memRoot = path.join(dir, '.yuna', 'memory');
		fs.mkdirSync(memRoot, { recursive: true });
		fs.writeFileSync(path.join(memRoot, 'note.md'), 'local 记忆', 'utf-8');
		const handler = new IdeMemoryUrlHandler();
		const resource = await handler.resolve(parseInternalUrl('memory://root/note.md'), { cwd: dir } as ResolveContext);
		expect(resource.content).toBe('local 记忆');
	});

	it('未命中区分：根缺失给「尚无记忆产物」；文件缺失给 Memory file not found', async () => {
		const handler = new IdeMemoryUrlHandler();
		// info cwd 存在但记忆根不存在 → 根缺失
		await expect(handler.resolve(parseInternalUrl('memory://root'), { cwd: dir } as ResolveContext)).rejects.toThrow(
			/记忆产物/,
		);
		// info 根存在但目标文件缺失 → 文件缺失
		const withRoot = makeWorkspace('摘要');
		try {
			await expect(
				handler.resolve(parseInternalUrl('memory://root/missing.md'), { cwd: withRoot } as ResolveContext),
			).rejects.toThrow(/Memory file not found/);
		} finally {
			fs.rmSync(withRoot, { recursive: true, force: true });
		}
	});

	it('mnemopi 旧形状适配器（纯正文串）：最小行渲染（id+正文，省略 bank/store 行）', async () => {
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			// info 旧适配器形状：直接返回正文串
			findById: async (_cwd, id) => (id === 'rec-1' ? '旧形状记忆正文' : undefined),
		});
		const handler = new IdeMemoryUrlHandler();
		const resource = await handler.resolve(parseInternalUrl('memory://rec-1'), { cwd: dir } as ResolveContext);
		expect(resource.contentType).toBe('text/markdown');
		expect(resource.content).toContain('---\nid: rec-1\n---\n\n旧形状记忆正文');
		expect(resource.content).not.toContain('bank:');
	});

	it('promptDoc 按真实后端门控：local 广告；mnemopi 省略', async () => {
		const handler = new IdeMemoryUrlHandler();
		setMemoryUrlProvider({ backendId: () => 'local' });
		expect(handler.promptDoc()).toContain('memory://root');
		setMemoryUrlProvider({ backendId: () => 'mnemopi' });
		expect(handler.promptDoc()).toBeUndefined();
	});
});

describe('IdeMemoryUrlHandler 会话身份绑定三层', () => {
	afterEach(() => {
		setMemoryUrlProvider(undefined);
		setMemorySessionRegistry(undefined);
	});

	it('第一层：sessionFile 精确绑定（无 cwd 时用条目 cwd 钉根）', async () => {
		const workspace = makeWorkspace('# 会话A 记忆摘要\n');
		try {
			setMemorySessionRegistry({
				list: () => [{ sessionFile: 'sf-1', cwd: workspace }],
			});
			const handler = new IdeMemoryUrlHandler();
			const resource = await handler.resolve(parseInternalUrl('memory://root'), {
				sessionFile: 'sf-1',
			} as ResolveContext);
			expect(resource.content).toContain('会话A 记忆摘要');
		} finally {
			fs.rmSync(workspace, { recursive: true, force: true });
		}
	});

	it('第一层：sessionId 精确绑定优先于 cwd；绑定条目后端事实生效', async () => {
		const workspace = makeWorkspace('# 摘要\n');
		try {
			setMemorySessionRegistry({
				list: () => [{ sessionId: 'thread-1', cwd: workspace, backendId: 'mnemopi' }],
			});
			setMemoryUrlProvider({ backendId: () => 'local' });
			const handler = new IdeMemoryUrlHandler();
			// info 条目后端（mnemopi）压过提供方全局后端（local）：root 读拒绝并给 recall 指引
			await expect(
				handler.resolve(parseInternalUrl('memory://root'), {
					sessionId: 'thread-1',
					cwd: workspace,
				} as ResolveContext),
			).rejects.toThrow(/mnemopi[\s\S]*recall/);
		} finally {
			fs.rmSync(workspace, { recursive: true, force: true });
		}
	});

	it('第一层：精确身份失配 → off（resolve 拒绝 / locate null / complete 空）', async () => {
		const handler = new IdeMemoryUrlHandler();
		setMemorySessionRegistry({ list: () => [{ sessionFile: 'sf-1', cwd: '/tmp/x' }] });
		await expect(
			handler.resolve(parseInternalUrl('memory://root'), { sessionFile: 'gone' } as ResolveContext),
		).rejects.toThrow(/Unknown protocol/);
		expect(await handler.locate(parseInternalUrl('memory://root'), { sessionFile: 'gone' } as ResolveContext)).toBeNull();
		expect(await handler.complete(undefined, { sessionFile: 'gone' } as ResolveContext)).toEqual([]);
	});

	it('第二层：唯一 cwd 会话绑定；同 cwd 多会话不绑定但根仍按 cwd 钉定', async () => {
		const workspace = makeWorkspace('# 唯一 cwd 摘要\n');
		try {
			setMemorySessionRegistry({ list: () => [{ cwd: workspace, backendId: 'local' }] });
			setMemoryUrlProvider({ backendId: () => 'local' });
			const handler = new IdeMemoryUrlHandler();
			const bound = await handler.resolve(parseInternalUrl('memory://root'), { cwd: workspace } as ResolveContext);
			expect(bound.content).toContain('唯一 cwd 摘要');
			// info 同 cwd 两会话 → 不绑定单一身份，但根仍作用域到 cwd
			setMemorySessionRegistry({
				list: () => [
					{ cwd: workspace },
					{ sessionId: 'peer', cwd: workspace },
				],
			});
			const scoped = await handler.resolve(parseInternalUrl('memory://root'), { cwd: workspace } as ResolveContext);
			expect(scoped.content).toContain('唯一 cwd 摘要');
		} finally {
			fs.rmSync(workspace, { recursive: true, force: true });
		}
	});

	it('第三层：legacy（无身份无 cwd）全注册表扫描回退', async () => {
		// info wsA 根存在但无摘要文件（早期会话未产出）；wsB 有摘要 → 扫描命中 B
		const wsA = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-mem-legacy-a-'));
		fs.mkdirSync(path.join(wsA, '.yuna', 'memory'), { recursive: true });
		const wsB = makeWorkspace('# B 项目摘要\n');
		try {
			setMemorySessionRegistry({
				list: () => [{ cwd: wsA }, { cwd: wsB }],
			});
			const handler = new IdeMemoryUrlHandler();
			const resource = await handler.resolve(parseInternalUrl('memory://root'));
			expect(resource.content).toContain('B 项目摘要');
		} finally {
			fs.rmSync(wsA, { recursive: true, force: true });
			fs.rmSync(wsB, { recursive: true, force: true });
		}
	});

	it('第三层：legacy 的 mnemopi id 按注册表 cwd 扫描回退', async () => {
		setMemorySessionRegistry({
			list: () => [{ cwd: '/ws/a' }, { cwd: '/ws/b' }],
		});
		const seenCwds: string[] = [];
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			findById: async (cwd, id) => {
				seenCwds.push(cwd);
				return cwd === '/ws/b' && id === 'rec-9' ? makeHit({ id: 'rec-9', content: 'B 库记忆' }) : undefined;
			},
		});
		const handler = new IdeMemoryUrlHandler();
		const resource = await handler.resolve(parseInternalUrl('memory://rec-9'));
		expect(seenCwds).toEqual(['/ws/a', '/ws/b']);
		expect(resource.content).toContain('B 库记忆');
	});

	it('绑定会话无 cwd：不静默返回未查询，按注册表工作区直查 bank', async () => {
		setMemorySessionRegistry({
			list: () => [
				{ sessionId: 'thread-nocwd', backendId: 'mnemopi' },
				{ cwd: '/ws/b', backendId: 'mnemopi' },
			],
		});
		const seenCwds: string[] = [];
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			findById: async (cwd, id) => {
				seenCwds.push(cwd);
				return cwd === '/ws/b' && id === 'rec-10' ? makeHit({ id: 'rec-10', content: '注册表命中' }) : undefined;
			},
		});
		const handler = new IdeMemoryUrlHandler();
		// info 第一层精确绑定到无 cwd 的会话：旧实现直接返 undefined（从未查询）
		const resource = await handler.resolve(parseInternalUrl('memory://rec-10'), {
			sessionId: 'thread-nocwd',
		} as ResolveContext);
		expect(seenCwds).toEqual(['/ws/b']);
		expect(resource.content).toContain('注册表命中');
	});

	it('绑定会话有工作区：单点直查该会话的 bank（不扫描注册表）', async () => {
		setMemorySessionRegistry({
			list: () => [{ sessionId: 'thread-1', cwd: '/ws/own' }, { cwd: '/ws/other' }],
		});
		const seenCwds: string[] = [];
		setMemoryUrlProvider({
			backendId: () => 'mnemopi',
			findById: async (cwd, id) => {
				seenCwds.push(cwd);
				return id === 'rec-11' ? makeHit({ id: 'rec-11', content: '本会话记忆' }) : undefined;
			},
		});
		const handler = new IdeMemoryUrlHandler();
		const resource = await handler.resolve(parseInternalUrl('memory://rec-11'), {
			sessionId: 'thread-1',
		} as ResolveContext);
		expect(seenCwds).toEqual(['/ws/own']);
		expect(resource.content).toContain('本会话记忆');
	});

	it('第三层：legacy + 注册表仅 hindsight 会话 → hindsight 纠正指引', async () => {
		setMemorySessionRegistry({
			list: () => [{ sessionId: 'h-1', backendId: 'hindsight' }],
		});
		setMemoryUrlProvider({ backendId: () => 'local' });
		const handler = new IdeMemoryUrlHandler();
		await expect(handler.resolve(parseInternalUrl('memory://rec-1'))).rejects.toThrow(
			/hindsight[\s\S]*recall/,
		);
	});

	it('第三层：注册表存在 mnemopi 会话时不误判 hindsight（走后端不可寻址指引）', async () => {
		setMemorySessionRegistry({
			list: () => [
				{ sessionId: 'm-1', backendId: 'mnemopi' },
				{ sessionId: 'h-1', backendId: 'hindsight' },
			],
		});
		setMemoryUrlProvider({
			backendId: () => 'local',
			findById: async () => undefined,
		});
		const handler = new IdeMemoryUrlHandler();
		await expect(handler.resolve(parseInternalUrl('memory://rec-1'))).rejects.toThrow(
			/memory:\/\/<id> 在当前记忆后端/,
		);
	});

	it('无 cwd 且无注册表：诚实报错（工作区上下文缺失）', async () => {
		const handler = new IdeMemoryUrlHandler();
		await expect(handler.resolve(parseInternalUrl('memory://root'))).rejects.toThrow(/工作区上下文/);
	});
});

describe('IdeMemoryUrlHandler locate create 语义', () => {
	afterEach(() => {
		setMemoryUrlProvider(undefined);
		setMemorySessionRegistry(undefined);
	});

	it('create：缺失目标返回可创建路径（绝不创建文件）；已存在返回真实路径', async () => {
		const workspace = makeWorkspace('# 摘要\n');
		try {
			const handler = new IdeMemoryUrlHandler();
			const context = { cwd: workspace } as ResolveContext;
			const created = await handler.locate(parseInternalUrl('memory://root/new-note.md'), context, {
				create: true,
			});
			expect(created).toBe(path.join(workspace, '.yuna', 'memory', 'new-note.md'));
			await expect(fs.promises.stat(created!)).rejects.toThrow();
			const existing = await handler.locate(parseInternalUrl('memory://root'), context);
			expect(existing).toBe(path.join(workspace, '.yuna', 'memory', 'memory_summary.md'));
		} finally {
			fs.rmSync(workspace, { recursive: true, force: true });
		}
	});

	it('create：遍历与逃逸拒绝（包裹校验 fail-closed）', async () => {
		const workspace = makeWorkspace('# 摘要\n');
		try {
			const handler = new IdeMemoryUrlHandler();
			const context = { cwd: workspace } as ResolveContext;
			await expect(
				handler.locate(parseInternalUrl('memory://root/../../etc/passwd'), context, { create: true }),
			).rejects.toThrow(/traversal|escapes/);
		} finally {
			fs.rmSync(workspace, { recursive: true, force: true });
		}
	});
});
