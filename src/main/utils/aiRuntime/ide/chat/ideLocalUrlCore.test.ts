import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
	IdeLocalUrlHandler,
	buildEvalUrlRoots,
	copyLocalArtifacts,
	formatImageQuestionGuidance,
	listLocalFiles,
	migrateLocalArtifactsForOptions,
	resetLocalRootOverrideForTests,
	resolveLocalOptions,
	resolveLocalRoot,
	resolveLocalUrlToPath,
	setLocalRootOverride,
	splitImageQuestionTarget,
} from './ideLocalUrlCore';
import { parseInternalUrl } from './ideUrlParseCore';
import { AgentRegistryCore } from '../registry/agentRegistryCore';
import type { ResolveContext } from './ideUrlRouterTypes';

describe('local:// 根解析三级回退', () => {
	afterEach(() => {
		// info 进程级覆盖与注册表均为进程全局：用例间复位防串扰
		resetLocalRootOverrideForTests();
		AgentRegistryCore.resetGlobalForTests();
	});

	it('第一级：上下文注入优先于进程级覆盖与注册表兜底', () => {
		setLocalRootOverride({ sessionId: 'override' });
		AgentRegistryCore.global().register({ id: 'main-1', displayName: 'm', kind: 'main', artifactsDir: '/reg' });
		const options = resolveLocalOptions({ localProtocolOptions: { sessionId: 'ctx' } });
		expect(options?.sessionId).toBe('ctx');
	});

	it('第二级：进程级覆盖（含 sessionId）在上下文缺失时生效', () => {
		setLocalRootOverride({ sessionId: 'override', artifactsDir: '/ov' });
		const options = resolveLocalOptions({});
		expect(options).toEqual({ sessionId: 'override', artifactsDir: '/ov' });
	});

	it('第三级：进程注册表 main 会话兜底（yuna 会话架构适配）', () => {
		AgentRegistryCore.global().register({ id: 'main-2', displayName: 'm', kind: 'main', artifactsDir: '/reg-art' });
		const options = resolveLocalOptions({});
		expect(options).toEqual({ sessionId: 'main-2', artifactsDir: '/reg-art' });
	});

	it('三级全缺时 undefined（调用方报 No session）', () => {
		expect(resolveLocalOptions({})).toBeUndefined();
		expect(resolveLocalOptions(undefined)).toBeUndefined();
	});

	it('注册表兜底仅认 main 类别（sub 不参与）', () => {
		AgentRegistryCore.global().register({ id: 'sub-1', displayName: 's', kind: 'sub', artifactsDir: '/sub' });
		expect(resolveLocalOptions({})).toBeUndefined();
	});

	it('handler.resolve 无任何来源时抛 No session；覆盖安装后可用', async () => {
		const handler = new IdeLocalUrlHandler();
		await expect(handler.resolve(parseInternalUrl('local://x.md'))).rejects.toThrow(/No session/);
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-ov-'));
		try {
			setLocalRootOverride({ sessionId: 'ov', overrideRoot: root });
			const resource = await handler.resolve(parseInternalUrl('local://'), {});
			expect(resource.content).toContain('# Local');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});

describe('resolveLocalRoot 与值式根选项', () => {
	afterEach(() => {
		resetLocalRootOverrideForTests();
	});

	it('overrideRoot（测试注入）最高优先', () => {
		const root = resolveLocalRoot({ sessionId: 't', overrideRoot: '/tmp/x' });
		expect(root).toBe(path.resolve('/tmp/x'));
	});

	it('artifactsDir 派生 local 子目录；无 artifactsDir 退临时短根（按 sessionId 派生）', () => {
		expect(resolveLocalRoot({ sessionId: 's1', artifactsDir: '/art' })).toBe(path.resolve('/art', 'local'));
		const shortRoot = resolveLocalRoot({ sessionId: 's1' }, 'linux');
		expect(shortRoot).toContain('yuna-local');
		expect(shortRoot).toContain('s1');
	});

	it('Windows 长路径退临时短根（防 MAX_PATH）', () => {
		const longDir = 'D:/' + 'a'.repeat(200);
		const root = resolveLocalRoot({ sessionId: 's1', artifactsDir: longDir }, 'win32');
		expect(root).toContain('yuna-local');
	});
});

describe('copyLocalArtifacts 与会话迁移入口', () => {
	it('递归复制全部工件；同根/源缺失无操作', async () => {
		const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-copy-'));
		const source = path.join(base, 'src-root');
		const destination = path.join(base, 'dst-root');
		try {
			await fs.mkdir(path.join(source, 'plans'), { recursive: true });
			await fs.writeFile(path.join(source, 'plans', 'a.md'), '# 计划', 'utf8');
			await fs.writeFile(path.join(source, 'top.txt'), 'top', 'utf8');
			await copyLocalArtifacts(source, destination);
			expect(await fs.readFile(path.join(destination, 'plans', 'a.md'), 'utf8')).toBe('# 计划');
			expect(await fs.readFile(path.join(destination, 'top.txt'), 'utf8')).toBe('top');
			// info 同根与源缺失均为无操作
			await copyLocalArtifacts(source, source);
			await copyLocalArtifacts(path.join(base, 'missing'), destination);
		} finally {
			await fs.rm(base, { recursive: true, force: true });
		}
	});

	it('migrateLocalArtifactsForOptions 按两侧根选项解析后迁移', async () => {
		const base = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-migrate-'));
		const sourceRoot = path.join(base, 'a');
		const destinationRoot = path.join(base, 'b');
		try {
			await fs.mkdir(sourceRoot, { recursive: true });
			await fs.writeFile(path.join(sourceRoot, 'handoff.md'), '交接数据', 'utf8');
			await migrateLocalArtifactsForOptions(
				{ sessionId: 's1', overrideRoot: sourceRoot },
				{ sessionId: 's2', overrideRoot: destinationRoot },
			);
			expect(await fs.readFile(path.join(destinationRoot, 'handoff.md'), 'utf8')).toBe('交接数据');
		} finally {
			await fs.rm(base, { recursive: true, force: true });
		}
	});
});

describe('listLocalFiles（newest-first 根内文件清单）', () => {
	it('按 mtime 降序（同刻按名）；根缺失返回空', async () => {
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-list-'));
		try {
			await fs.mkdir(path.join(root, 'sub'), { recursive: true });
			await fs.writeFile(path.join(root, 'older.md'), '旧', 'utf8');
			await fs.writeFile(path.join(root, 'sub', 'newer.md'), '新', 'utf8');
			const oldTime = Date.now() - 60_000;
			await fs.utimes(path.join(root, 'older.md'), new Date(oldTime), new Date(oldTime));
			const entries = await listLocalFiles({ sessionId: 't', overrideRoot: root });
			expect(entries.map((entry) => entry.name)).toEqual(['sub/newer.md', 'older.md']);
			expect(entries[1].url).toBe('local://older.md');
			expect(entries[1].path).toBe(path.join(root, 'older.md'));
			expect(entries[0].size).toBeGreaterThan(0);
			expect(entries[1].mtimeMs).toBe(oldTime);
			// info 根缺失 → 空清单（picker 场景容错）
			const missing = await listLocalFiles({ sessionId: 't', overrideRoot: path.join(root, 'gone') });
			expect(missing).toEqual([]);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('handler 裸 local:// 根列表消费该清单（最新修改在前）', async () => {
		const handler = new IdeLocalUrlHandler();
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-order-'));
		try {
			const context: ResolveContext = { localProtocolOptions: { sessionId: 't', overrideRoot: root } };
			await fs.mkdir(path.join(root, 'sub'), { recursive: true });
			await fs.writeFile(path.join(root, 'older.md'), '旧', 'utf8');
			await fs.writeFile(path.join(root, 'sub', 'newer.md'), '新', 'utf8');
			const oldTime = Date.now() - 60_000;
			await fs.utimes(path.join(root, 'older.md'), new Date(oldTime), new Date(oldTime));
			const listing = await handler.resolve(parseInternalUrl('local://'), context);
			expect(listing.content).toContain('2 files available');
			// info 最新文件排在更旧文件之前（与 listLocalFiles 同序）
			expect(listing.content.indexOf('sub/newer.md')).toBeLessThan(listing.content.indexOf('- [older.md]'));
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});

describe('complete 补全缓存（LRU + TTL）', () => {
	it('TTL 窗口内复用缓存；根内新增文件过期后可见', async () => {
		const handler = new IdeLocalUrlHandler();
		const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-local-cache-'));
		try {
			const context: ResolveContext = { localProtocolOptions: { sessionId: 't', overrideRoot: root } };
			await fs.writeFile(path.join(root, 'first.md'), 'a', 'utf8');
			const first = await handler.complete(undefined, context);
			expect(first.map((entry) => entry.value)).toEqual(['first.md']);
			// info TTL 内新增文件走缓存（不重扫）
			await fs.writeFile(path.join(root, 'second.md'), 'b', 'utf8');
			const cached = await handler.complete(undefined, context);
			expect(cached.map((entry) => entry.value)).toEqual(['first.md']);
			// info 过期后重扫可见新文件
			await new Promise((resolve) => setTimeout(resolve, 2100));
			const refreshed = await handler.complete(undefined, context);
			expect(refreshed.map((entry) => entry.value)).toEqual(['first.md', 'second.md']);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	it('根缺失返回空候选；无会话来源返回空', async () => {
		const handler = new IdeLocalUrlHandler();
		const missing = await handler.complete(undefined, {
			localProtocolOptions: { sessionId: 't', overrideRoot: path.join(os.tmpdir(), 'yuna-gone-xyz') },
		});
		expect(missing).toEqual([]);
		expect(await handler.complete(undefined, {})).toEqual([]);
	});
});

describe('splitImageQuestionTarget（?q= 视觉问法剥离）', () => {
	/** imageQuestion scheme 判定（local/attachment 声明该能力） */
	const isImageQuestionScheme = (scheme: string): boolean => scheme === 'local' || scheme === 'attachment';

	it('声明 imageQuestion 的 scheme 剥离 ?q= 并提取问题', () => {
		const result = splitImageQuestionTarget('local://img/shot.png?q=这个界面有几个按钮', isImageQuestionScheme);
		expect(result.path).toBe('local://img/shot.png');
		expect(result.question).toBe('这个界面有几个按钮');
	});

	it('attachment:// 同样生效', () => {
		const result = splitImageQuestionTarget('attachment://1?q=图里写了什么', isImageQuestionScheme);
		expect(result.path).toBe('attachment://1');
		expect(result.question).toBe('图里写了什么');
	});

	it('未声明 imageQuestion 的 scheme 原样保留 query', () => {
		const result = splitImageQuestionTarget('mcp://res?x=1', isImageQuestionScheme);
		expect(result.path).toBe('mcp://res?x=1');
		expect(result.question).toBeUndefined();
	});

	it('普通文件路径（无 scheme）剥离 ?q=', () => {
		const result = splitImageQuestionTarget('D:/pic/a.png?q=what', isImageQuestionScheme);
		expect(result.path).toBe('D:/pic/a.png');
		expect(result.question).toBe('what');
	});

	it('无 q 参数或无 query 时原样返回', () => {
		expect(splitImageQuestionTarget('local://a.png?other=1', isImageQuestionScheme).path).toBe('local://a.png?other=1');
		expect(splitImageQuestionTarget('local://a.png', isImageQuestionScheme)).toEqual({ path: 'local://a.png' });
	});
});

describe('formatImageQuestionGuidance（视觉问法指引文案）', () => {
	it('生成 ?q= 用法指引', () => {
		expect(formatImageQuestionGuidance('local://img/a.png')).toContain('local://img/a.png?q=<question>');
	});
});

describe('resolveLocalUrlToPath / buildEvalUrlRoots', () => {
	it('URL 解析为根下磁盘路径；遍历拒绝', () => {
		const options = { sessionId: 't', overrideRoot: '/root-x' };
		expect(resolveLocalUrlToPath('local://plans/a.md', options, 'linux')).toBe(
			path.resolve('/root-x', 'plans/a.md'),
		);
		expect(() => resolveLocalUrlToPath('local://../escape', options, 'linux')).toThrow(/traversal|escapes/);
	});

	it('eval 根映射：scheme → 磁盘根', () => {
		const roots = buildEvalUrlRoots({ sessionId: 't', overrideRoot: '/root-eval' });
		expect(roots.local).toBe(path.resolve('/root-eval'));
	});
});
