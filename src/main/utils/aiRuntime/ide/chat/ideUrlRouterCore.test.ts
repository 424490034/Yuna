import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseInternalUrl } from './ideUrlParseCore';
import { IdeUrlRouter, type UrlTarget } from './ideUrlRouterCore';
import type {
	InternalResource,
	ProtocolHandler,
	ResolveContext,
	SchemeSpec,
	UrlToolSession,
	WriteContext,
} from './ideUrlRouterTypes';

/** 构建最小可用 handler（覆盖 register 不变量所需的全部形态） */
function makeHandler(overrides: Partial<ProtocolHandler> & { scheme: string; spec: SchemeSpec }): ProtocolHandler {
	return {
		resolve: async (url): Promise<InternalResource> => ({
			url: url.href,
			content: 'resolved',
			contentType: 'text/plain',
		}),
		...overrides,
	} as ProtocolHandler;
}

/** 纯读 virtual scheme 的标准 spec */
const VIRTUAL_SPEC: SchemeSpec = { backing: 'virtual', selectors: 'none', immutable: true };

/** 可定位 file scheme 的标准 spec（lines 选择器） */
const FILE_SPEC: SchemeSpec = { backing: 'file', selectors: 'lines', immutable: false, linkable: true };

describe('内部 URL 路由核心', () => {
	beforeEach(() => {
		IdeUrlRouter.resetForTests();
	});

	it('register 不变量：via=handler 无 write() 抛错', () => {
		const router = IdeUrlRouter.instance();
		const handler = makeHandler({
			scheme: 'dev1',
			spec: { ...VIRTUAL_SPEC, write: { via: 'handler', payload: 'text', scope: 'device', tier: () => 'exec' } },
		});
		expect(() => router.register(handler)).toThrow(/lacks write\(\)/);
	});

	it('register 不变量：有 write() 但 via 非 handler 抛错', () => {
		const router = IdeUrlRouter.instance();
		const handler = makeHandler({ scheme: 'dev2', spec: { ...VIRTUAL_SPEC } });
		(handler as { write?: unknown }).write = async () => undefined;
		expect(() => router.register(handler)).toThrow(/write\.via is absent/);
	});

	it('register 不变量：via=file 需 file backing + locate + 可变', () => {
		const router = IdeUrlRouter.instance();
		expect(() =>
			router.register(
				makeHandler({
					scheme: 'dev3',
					spec: {
						backing: 'virtual',
						selectors: 'none',
						immutable: false,
						write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
					},
				}),
			),
		).toThrow(/requires backing "file"/);
		expect(() =>
			router.register(
				makeHandler({
					scheme: 'dev4',
					spec: {
						backing: 'file',
						selectors: 'none',
						immutable: true,
						write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
					},
					locate: async () => null,
				}),
			),
		).toThrow(/contradicts spec\.immutable/);
		expect(() =>
			router.register(
				makeHandler({
					scheme: 'dev5',
					spec: {
						backing: 'file',
						selectors: 'none',
						immutable: false,
						write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
					},
				}),
			),
		).toThrow(/requires a locate\(\) hook/);
	});

	it('register 不变量：sandbox scope 需 linkable + locateSync', () => {
		const router = IdeUrlRouter.instance();
		expect(() =>
			router.register(
				makeHandler({
					scheme: 'dev6',
					spec: {
						backing: 'file',
						selectors: 'none',
						immutable: false,
						write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
					},
					locate: async () => null,
				}),
			),
		).toThrow(/requires spec\.linkable/);
	});

	it('normalize：单斜杠别名与路径前缀粘连', () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'local',
				spec: { ...FILE_SPEC, singleSlashAlias: true, pathAuthority: true },
				locate: async () => null,
				locateSync: () => undefined,
			}),
		);
		expect(router.normalize('local:/x.md')).toBe('local://x.md');
		expect(router.normalize('/repo/local://x.md')).toBe('local://x.md');
		expect(router.normalize('local://ok.md')).toBe('local://ok.md');
		// info 未声明别名 scheme 的单斜杠不改写
		router.register(makeHandler({ scheme: 'strict', spec: { ...VIRTUAL_SPEC } }));
		expect(router.normalize('strict:/x')).toBe('strict:/x');
	});

	it('writeTier：非 URL 返回 write；无 spec.write 拒绝为只读；有 policy 走 tier', () => {
		const router = IdeUrlRouter.instance();
		router.register(makeHandler({ scheme: 'ro', spec: { ...VIRTUAL_SPEC } }));
		router.register(
			makeHandler({
				scheme: 'devw',
				spec: {
					...VIRTUAL_SPEC,
					write: { via: 'handler', payload: 'text', scope: 'device', tier: () => 'read' },
				},
				write: async () => undefined,
			}),
		);
		expect(router.writeTier('not-a-url', 'x', undefined)).toBe('write');
		expect(router.writeTier('ro://a', 'x', undefined)).toEqual({
			tier: 'write',
			policy: 'deny',
			reason: 'ro:// URLs are read-only',
		});
		expect(router.writeTier('devw://tool', 'x', undefined)).toBe('read');
	});

	it('readTier：全文子串扫描取最大档位', () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'devx',
				spec: { ...VIRTUAL_SPEC, readTier: 'exec' },
			}),
		);
		router.register(makeHandler({ scheme: 'devy', spec: { ...VIRTUAL_SPEC } }));
		expect(router.readTier('普通文本 read://a devx://b devy://c')).toBe('exec');
		expect(router.readTier('devy://c only')).toBe('read');
	});

	it('resolve：immutable 以 spec 兜底；未注册 scheme 走 MCP 兜底（注册后）', async () => {
		const router = IdeUrlRouter.instance();
		router.register(makeHandler({ scheme: 'virt', spec: { ...VIRTUAL_SPEC } }));
		const resolved = await router.resolve('virt://a');
		expect(resolved.immutable).toBe(true);
		// info 未注册 scheme：未注册 MCP 兜底时不可解析
		expect(router.canResolve('custom://x')).toBe(false);
		// info 注册 MCP 兜底 handler（无 complete 等可选钩子）后未注册 scheme 可解析
		router.register(
			makeHandler({
				scheme: 'mcp',
				spec: { backing: 'remote', selectors: 'opaque', immutable: true },
			}),
		);
		expect(router.canResolve('custom://x')).toBe(true);
		expect(router.canResolve('urn:example:doc')).toBe(true);
		const fallback = await router.resolve('custom://x');
		expect(fallback.content).toBe('resolved');
	});

	it('peelWriteSelector：仅放行 raw/conflicts，其余抛错', () => {
		const router = IdeUrlRouter.instance();
		router.register(makeHandler({ scheme: 'fl', spec: { ...FILE_SPEC } }));
		expect(router.peelWriteSelector('fl://a/b.md:raw', 'write')).toBe('fl://a/b.md');
		expect(() => router.peelWriteSelector('fl://a/b.md:1-20', 'write')).toThrow(/does not accept/);
	});

	it('peelWriteSelector：设备 URL 拒绝任何选择器（审批按未剥离 URL 判定）', () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'dv',
				spec: {
					backing: 'device',
					selectors: 'lines',
					immutable: true,
					write: { via: 'handler', payload: 'text', scope: 'device', tier: () => 'read' },
				},
				write: async () => ({ content: [{ type: 'text', text: 'ok' }] }),
			}),
		);
		expect(() => router.peelWriteSelector('dv://tool:raw', 'write')).toThrow(/device URL/);
		expect(() => router.peelWriteSelector('dv://tool/help:1-20', 'write')).toThrow(/device URL/);
	});

	it('target：file-backed locate 命中走 file 管道；未命中走 resource', async () => {
		const router = IdeUrlRouter.instance();
		const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-router-'));
		try {
			const realRoot = await fs.realpath(tmpRoot);
			router.register(
				makeHandler({
					scheme: 'lf',
					spec: { ...FILE_SPEC },
					locate: async (url) => {
						// info host 或 path 段均可承载相对名（lf://a.md 与 lf://x/a.md 等价）
						const rel = url.rawHost + (url.rawPathname ?? '');
						const abs = path.join(realRoot, rel);
						try {
							await fs.access(abs);
							return abs;
						} catch {
							return null;
						}
					},
				}),
			);
			await fs.writeFile(path.join(tmpRoot, 'a.md'), 'x', 'utf8');
			const fileTarget: UrlTarget | null = await router.target('lf://a.md');
			expect(fileTarget?.kind).toBe('file');
			// info 尾部选择器随 target 剥离
			const selTarget = await router.target('lf://a.md:raw:1-2');
			expect(selTarget?.kind).toBe('file');
			if (selTarget?.kind === 'file') expect(selTarget.sel).toBe('raw:1-2');
			const resTarget = await router.target('lf://missing.md');
			expect(resTarget?.kind).toBe('resource');
			expect(await router.target('plain/path.md')).toBeNull();
		} finally {
			await fs.rm(tmpRoot, { recursive: true, force: true });
		}
	});

	it('write：只读 scheme 抛错；handler 写直通', async () => {
		const router = IdeUrlRouter.instance();
		router.register(makeHandler({ scheme: 'ro2', spec: { ...VIRTUAL_SPEC } }));
		const seen: Array<{ url: string; content: string; ctx?: WriteContext }> = [];
		router.register(
			makeHandler({
				scheme: 'devw2',
				spec: {
					...VIRTUAL_SPEC,
					write: { via: 'handler', payload: 'text', scope: 'device', tier: () => 'exec' },
				},
				write: async (url, content, ctx) => {
					seen.push({ url: url.href, content, ctx });
					return {
						content: [{ type: 'text', text: 'done' }],
						details: { xdev: { tool: 'devw2', mode: 'execute', args: {} } },
					};
				},
			}),
		);
		await expect(router.write('ro2://a', 'x')).rejects.toThrow(/read-only/);
		const result = await router.write('devw2://t', 'payload', {
			toolCall: { id: 'call-1', context: { xdevApproved: true } },
		});
		expect(seen[0]?.ctx?.toolCall?.context?.xdevApproved).toBe(true);
		expect(result?.details?.xdev?.tool).toBe('devw2');
	});

	it('sandboxRoots：仅收集 sandbox 类别 scheme 的可定位根', async () => {
		const router = IdeUrlRouter.instance();
		const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-sandbox-'));
		try {
			const realRoot = await fs.realpath(tmpRoot);
			router.register(
				makeHandler({
					scheme: 'scratch',
					spec: {
						backing: 'file',
						selectors: 'none',
						immutable: false,
						linkable: true,
						write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
					},
					locate: async () => null,
					locateSync: (url) => {
						void parseInternalUrl(url.href);
						return realRoot;
					},
				}),
			);
			router.register(makeHandler({ scheme: 'other', spec: { ...FILE_SPEC } }));
			const roots = router.sandboxRoots();
			expect(roots).toEqual([realRoot]);
		} finally {
			await fs.rm(tmpRoot, { recursive: true, force: true });
		}
	});

	it('describe：按注册顺序收集可用 promptDoc 行', () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'doc1',
				spec: { ...VIRTUAL_SPEC },
				promptDoc: () => 'doc1 用法行',
			}),
		);
		router.register(makeHandler({ scheme: 'nodoc', spec: { ...VIRTUAL_SPEC } }));
		router.register(
			makeHandler({
				scheme: 'doc2',
				spec: { ...VIRTUAL_SPEC },
				promptDoc: (host) => (host.ruleCount > 0 ? 'doc2 用法行' : undefined),
			}),
		);
		const host = { skillUriAccess: true, ruleCount: 0, securityEnabled: false, settingsApproval: false };
		expect(router.describe(host)).toEqual(['doc1 用法行']);
	});

	it('requireLocal：可定位不可变 scheme 经 resolve 诊断；远端附 read 提示', async () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'sealed',
				spec: { ...VIRTUAL_SPEC },
				locate: async () => null,
			}),
		);
		router.register(
			makeHandler({
				scheme: 'rem',
				spec: { backing: 'remote', selectors: 'none', immutable: true },
			}),
		);
		await expect(router.requireLocal('sealed://missing', 'load')).rejects.toThrow(/no local file backs/);
		await expect(router.requireLocal('rem://doc', 'load')).rejects.toThrow(/Use `read rem:\/\/doc`/);
	});

	it('fileWritable 与 isGlob 语义', () => {
		const router = IdeUrlRouter.instance();
		router.register(
			makeHandler({
				scheme: 'editfile',
				spec: {
					backing: 'file',
					selectors: 'lines',
					immutable: false,
					pathAuthority: true,
					linkable: true,
					write: { via: 'file', payload: 'text', scope: 'sandbox', tier: () => 'read' },
				},
				locate: async () => null,
				locateSync: () => undefined,
			}),
		);
		expect(router.fileWritable('editfile://a/b.md')).toBe(true);
		expect(router.fileWritable('editfile://a/b.md')).toBe(true);
		expect(router.isGlob('editfile://a/*.md')).toBe(true);
		expect(router.isGlob('editfile://a/b.md?x=1')).toBe(false);
		expect(router.isGlob('editfile://a/*.md?op=search')).toBe(true);
	});

	it('writeTier 接受 UrlToolSession（会话绑定）', async () => {
		const router = IdeUrlRouter.instance();
		const seen: Array<UrlToolSession | undefined> = [];
		router.register(
			makeHandler({
				scheme: 'devs',
				spec: {
					...VIRTUAL_SPEC,
					write: {
						via: 'handler',
						payload: 'text',
						scope: 'device',
						tier: (_url, _content, session) => {
							seen.push(session);
							return 'write';
						},
					},
				},
				write: async () => undefined,
			}),
		);
		const session: UrlToolSession = { threadId: 't1' };
		expect(router.writeTier('devs://tool', 'x', session)).toBe('write');
		expect(seen[0]?.threadId).toBe('t1');
		void (null as unknown as ResolveContext);
	});
});
