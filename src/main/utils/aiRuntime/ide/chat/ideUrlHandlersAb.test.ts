import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { parseInternalUrl } from './ideUrlParseCore';
import {
	IdeMcpUrlHandler,
	readMcpResource,
	setMcpResourceProvider,
	type McpResourceProvider,
} from './ideMcpUrlCore';
import { IdeRuleUrlHandler, setProcessRules } from './ideRuleUrlCore';
import { IdeMemoryUrlHandler } from './ideMemoryUrlCore';

describe('mcp:// handler', () => {
	const handler = new IdeMcpUrlHandler();

	afterEach(() => {
		setMcpResourceProvider(undefined);
	});

	/** 构建测试提供方（一台已连 server：具体资源 + 模板） */
	function makeProvider(overrides?: Partial<McpResourceProvider>): McpResourceProvider {
		return {
			getConnectedServers: () => ['notes'],
			getServerResources: (name) =>
				name === 'notes'
					? {
							resources: [{ uri: 'notes://x' }, { uri: 'catalog://root/' }],
							templates: [{ uriTemplate: 'notes://item/{id}' }],
						}
					: undefined,
			readServerResource: async (_name, uri) => ({
				contents: [{ text: `content of ${uri}` }],
			}),
			...overrides,
		};
	}

	it('spec：remote backing + opaque 选择器', () => {
		expect(handler.spec.backing).toBe('remote');
		expect(handler.spec.selectors).toBe('opaque');
	});

	it('mcp:// 包装形态读取（host+path 重组 URI）', async () => {
		setMcpResourceProvider(makeProvider());
		const resource = await handler.resolve(parseInternalUrl('mcp://notes://x'));
		expect(resource.content).toBe('content of notes://x');
		expect(resource.notes?.[0]).toContain('notes');
	});

	it('原生 URI 兜底（未注册 scheme；rawHref 字节保留含尾斜杠）', async () => {
		setMcpResourceProvider(makeProvider());
		const resource = await handler.resolve(parseInternalUrl('catalog://root/'));
		expect(resource.content).toBe('content of catalog://root/');
	});

	it('模板匹配取字面最长者；blob 内容占位', async () => {
		setMcpResourceProvider(
			makeProvider({
				readServerResource: async (_name, uri) =>
					uri === 'notes://item/7'
						? { contents: [{ blob: 'AAAA', mimeType: 'image/png' }] }
						: undefined,
			}),
		);
		const resource = await handler.resolve(parseInternalUrl('notes://item/7'));
		expect(resource.content).toContain('[Binary content: image/png');
	});

	it('无 server 广播报错列可用资源；provider 未注入诚实报错', async () => {
		setMcpResourceProvider(makeProvider());
		await expect(handler.resolve(parseInternalUrl('mcp://missing://x'))).rejects.toThrow(/No MCP server has resource/);
		setMcpResourceProvider(undefined);
		await expect(handler.resolve(parseInternalUrl('mcp://notes://x'))).rejects.toThrow(/No MCP provider/);
	});

	it('readMcpResource：waitMs 预算封顶后未命中返回 undefined', async () => {
		const provider = makeProvider({
			waitForPendingConnections: () => new Promise(() => undefined),
		});
		const resource = await readMcpResource(provider, parseInternalUrl('mcp://missing://x'), { waitMs: 50 });
		expect(resource).toBeUndefined();
	});

	it('readMcpResource：abort 立即向上终止（不吞中止；signal 贯穿 provider）', async () => {
		const controller = new AbortController();
		const seenSignals: Array<AbortSignal | undefined> = [];
		const provider = makeProvider({
			// info 模拟挂起连接永不就绪：等待必须靠 abort 终止而非预算
			waitForPendingConnections: () => new Promise(() => undefined),
			readServerResource: async (name, uri, options) => {
				seenSignals.push(options?.signal);
				return { contents: [{ text: `content of ${uri} from ${name}` }] };
			},
		});
		// info 目录未命中 → settle 等待中 abort → 直接 reject 'aborted'（不再续走读取）
		const pending = readMcpResource(provider, parseInternalUrl('mcp://missing://x'), {
			signal: controller.signal,
		});
		controller.abort();
		await expect(pending).rejects.toThrow(/aborted/);
		// info provider 读取路径未触达（abort 发生在 settle 等待段）
		expect(seenSignals).toHaveLength(0);
	});
});

describe('rule:// handler', () => {
	const handler = new IdeRuleUrlHandler();

	afterEach(() => {
		setProcessRules([]);
	});

	it('读规则正文（装配侧已剥 frontmatter）；未知规则列可用清单', async () => {
		setProcessRules([
			{ name: 'naming', content: '# naming 规则正文', filePath: 'D:/repo/.yuna/rules/naming.mdc' },
		]);
		const resource = await handler.resolve(parseInternalUrl('rule://naming'));
		expect(resource.content).toBe('# naming 规则正文');
		expect(resource.contentType).toBe('text/markdown');
		await expect(handler.resolve(parseInternalUrl('rule://nope'))).rejects.toThrow(/Unknown rule: nope/);
	});

	it('裸 rule://（无名）报错；locate 对无源文件规则返回 null', async () => {
		// info filePath 指向不存在文件：locate 的 ENOENT 语义返回 null（不虚构路径存在性）
		setProcessRules([{ name: 'naming', content: 'x', filePath: 'D:/repo/.yuna/rules/naming.mdc' }]);
		await expect(handler.resolve(parseInternalUrl('rule://'))).rejects.toThrow(/requires a rule name/);
		const located = await handler.locate(parseInternalUrl('rule://naming'));
		expect(located).toBeNull();
		// info 无源文件规则 locate 亦为 null
		setProcessRules([{ name: 'anon', content: 'y' }]);
		expect(await handler.locate(parseInternalUrl('rule://anon'))).toBeNull();
	});
});

describe('memory:// handler', () => {
	const handler = new IdeMemoryUrlHandler();

	/** 建临时工作区记忆根 */
	async function makeMemoryRoot(): Promise<{ cwd: string; cleanup(): Promise<void> }> {
		const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-mem-'));
		const memoryRoot = path.join(cwd, '.yuna', 'memory');
		await fs.mkdir(memoryRoot, { recursive: true });
		await fs.writeFile(path.join(memoryRoot, 'memory_summary.md'), '# 记忆摘要\n', 'utf8');
		await fs.writeFile(path.join(memoryRoot, 'topic-a.md'), '# 主题 A\n', 'utf8');
		return { cwd, cleanup: () => fs.rm(cwd, { recursive: true, force: true }) };
	}

	it('裸 memory://root 读默认摘要；带路径读主题文件', async () => {
		const { cwd, cleanup } = await makeMemoryRoot();
		try {
			const summary = await handler.resolve(parseInternalUrl('memory://root'), { cwd });
			expect(summary.content).toContain('记忆摘要');
			const topic = await handler.resolve(parseInternalUrl('memory://root/topic-a.md'), { cwd });
			expect(topic.content).toContain('主题 A');
			expect(topic.sourcePath).toContain('topic-a.md');
		} finally {
			await cleanup();
		}
	});

	it('未命中报错含记忆根；遍历拒绝；非 root 命名空间给纠正指引', async () => {
		const { cwd, cleanup } = await makeMemoryRoot();
		try {
			await expect(handler.resolve(parseInternalUrl('memory://root/missing.md'), { cwd })).rejects.toThrow(
				/not found|记忆根/,
			);
			await expect(handler.resolve(parseInternalUrl('memory://root/../etc'), { cwd })).rejects.toThrow(
				/traversal|escapes/,
			);
			await expect(handler.resolve(parseInternalUrl('memory://abc123'), { cwd })).rejects.toThrow(/不可寻址/);
		} finally {
			await cleanup();
		}
	});

	it('cwd 缺失诚实报错', async () => {
		await expect(handler.resolve(parseInternalUrl('memory://root'))).rejects.toThrow(/工作区上下文/);
	});
});
