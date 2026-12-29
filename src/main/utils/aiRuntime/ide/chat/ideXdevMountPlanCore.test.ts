import { computeXdevMountPlan, toXdevToolInstance } from './ideXdevMountPlanCore';
import type { IdeToolEntryLike } from './ideXdevMountPlanCore';

/** 构建最小 aiTool 条目 */
function makeEntry(description: string): IdeToolEntryLike {
	return { description, execute: async () => 'ok' };
}

/** 构建装配形态工具集（2 essential + 2 mcp + 1 扩展） */
function makeTools(): Record<string, unknown> {
	return {
		read: makeEntry('读取文件内容'),
		write: makeEntry('写入文件内容'),
		'mcp__fs__read_file': makeEntry('MCP 文件读取'),
		'mcp__fs__write_file': makeEntry('MCP 文件写入'),
		ext_scanner: makeEntry('扫描扩展工具'),
	};
}

describe('挂载计划核心', () => {
	it('灰度回退：xdev 关闭时原集同引用、零挂载', () => {
		const tools = makeTools();
		const plan = computeXdevMountPlan({ tools, xdevEnabled: false });
		expect(plan.topTools).toBe(tools);
		expect(plan.mounted).toHaveLength(0);
		expect(plan.removed).toHaveLength(0);
	});

	it('xdev 开启：discoverable 全挂载、essential/传输工具留顶层', () => {
		const tools = makeTools();
		const plan = computeXdevMountPlan({ tools, xdevEnabled: true });
		// info read/write 传输工具 + essential 留顶层（makeTools 无额外 essential）
		expect(Object.keys(plan.topTools)).toEqual(['read', 'write']);
		expect(plan.mounted.map((entry) => entry.name)).toEqual([
			'mcp__fs__read_file',
			'mcp__fs__write_file',
			'ext_scanner',
		]);
		expect(plan.removed).toEqual(['mcp__fs__read_file', 'mcp__fs__write_file', 'ext_scanner']);
	});

	it('顶层豁免：grep/web_search 等豁免名单恒留顶层', () => {
		const tools = { ...makeTools(), grep: makeEntry('内容搜索'), web_search: makeEntry('网页搜索') };
		const plan = computeXdevMountPlan({ tools, xdevEnabled: true });
		expect(Object.keys(plan.topTools)).toContain('grep');
		expect(Object.keys(plan.topTools)).toContain('web_search');
		expect(plan.mounted.map((entry) => entry.name)).not.toContain('grep');
	});

	it('declaredModes 覆盖名单兜底', () => {
		const tools = makeTools();
		const plan = computeXdevMountPlan({
			tools,
			xdevEnabled: true,
			declaredModes: { 'mcp__fs__read_file': 'essential' },
		});
		expect(Object.keys(plan.topTools)).toContain('mcp__fs__read_file');
		expect(plan.mounted.map((entry) => entry.name)).toEqual(['mcp__fs__write_file', 'ext_scanner']);
	});

	it('键序稳定：顶层键 = 原集键序过滤（不重排）', () => {
		const tools = { zebra: makeEntry('z'), read: makeEntry('r'), alpha: makeEntry('a') };
		const plan = computeXdevMountPlan({ tools, xdevEnabled: true });
		// info zebra/alpha discoverable 挂载；read 留顶层且键序保持
		expect(Object.keys(plan.topTools)).toEqual(['read']);
		expect(plan.mounted.map((entry) => entry.name)).toEqual(['zebra', 'alpha']);
	});

	it('dynamic 标记：非内置名单为 true；摘要取 description 首行', () => {
		const tools = makeTools();
		const plan = computeXdevMountPlan({
			tools,
			xdevEnabled: true,
			builtInNames: new Set(['ext_scanner']),
		});
		const mcp = plan.mounted.find((entry) => entry.name === 'mcp__fs__read_file');
		const ext = plan.mounted.find((entry) => entry.name === 'ext_scanner');
		expect(mcp?.dynamic).toBe(true);
		expect(ext?.dynamic).toBe(false);
		expect(mcp?.summary).toBe('MCP 文件读取');
	});

	it('toXdevToolInstance：执行器复用 + 错误转 isError', async () => {
		const entry: Parameters<typeof toXdevToolInstance>[0] = {
			name: 'dev1',
			tool: {
				description: '测试设备',
				execute: async (input) => `handled:${JSON.stringify(input)}`,
			},
			summary: '测试设备',
			dynamic: false,
		};
		const instance = toXdevToolInstance(entry, { type: 'object' }, () => 'read');
		const result = await instance.execute({ q: 1 });
		expect(result.text).toBe('handled:{"q":1}');
		expect(result.isError).toBeUndefined();
		const failEntry: Parameters<typeof toXdevToolInstance>[0] = {
			name: 'dev2',
			tool: {
				execute: async () => {
					throw new Error('boom');
				},
			},
			summary: 'x',
			dynamic: false,
		};
		const failInstance = toXdevToolInstance(failEntry);
		const failResult = await failInstance.execute({});
		expect(failResult.isError).toBe(true);
		expect(failResult.text).toBe('boom');
	});

	it('toXdevToolInstance：中止信号与更新回调透传到内层 execute', async () => {
		const controller = new AbortController();
		const updates: unknown[] = [];
		const entry: Parameters<typeof toXdevToolInstance>[0] = {
			name: 'dev-opts',
			tool: {
				execute: async (_input, options) => {
					const opts = options as { signal?: AbortSignal };
					return opts.signal === controller.signal ? 'signal-ok' : 'signal-missing';
				},
			},
			summary: '选项透传',
			dynamic: false,
		};
		const instance = toXdevToolInstance(entry);
		const result = await instance.execute(
			{},
			{ signal: controller.signal, onUpdate: (partial) => updates.push(partial) },
		);
		expect(result.text).toBe('signal-ok');
		expect(updates).toHaveLength(1);
	});

	it('toXdevToolInstance：AI SDK content 结果拆出文本与图片块', async () => {
		// 构造返回 content 形状（文本 + file-data 图片）的工具条目
		const entry: Parameters<typeof toXdevToolInstance>[0] = {
			name: 'dev-img',
			tool: {
				execute: async () => ({
					type: 'content',
					value: [
						{ type: 'text', text: 'shot' },
						{ type: 'file-data', data: 'AAAA', mediaType: 'image/png' },
					],
				}),
			},
			summary: '截图设备',
			dynamic: false,
		};
		const instance = toXdevToolInstance(entry);
		const result = await instance.execute({});
		// 文本与图片分离：图片经 images 透传，不混入文本 JSON
		expect(result.text).toBe('shot');
		expect(result.images).toEqual([{ data: 'AAAA', mimeType: 'image/png' }]);
	});

	it('toXdevToolInstance：官方工具桥 media 图片块经 xd:// 同样透传', async () => {
		// info 官方工具桥将附件图片编码为 media 块（例如 office_render 的页面图片）；
		//      xd:// 设备适配若只认 file-data/image，模型就看不到渲染图，只能退回坐标截图。
		const entry: Parameters<typeof toXdevToolInstance>[0] = {
			name: 'official-render',
			tool: {
				execute: async () => ({
					type: 'content',
					value: [
						{ type: 'text', text: 'PowerPoint slide 1, 1100×619.' },
						{ type: 'media', data: 'BBBB', mediaType: 'image/png' },
					],
				}),
			},
			summary: '渲染结果',
			dynamic: true,
		};
		const result = await toXdevToolInstance(entry).execute({});
		expect(result.text).toBe('PowerPoint slide 1, 1100×619.');
		expect(result.images).toEqual([{ data: 'BBBB', mimeType: 'image/png' }]);
	});

});

/** 构建分层灰度工具集（传输/豁免/essential/档表 discoverable 混合） */
function makeTierTools(): Record<string, unknown> {
	return {
		read: makeEntry('读取文件内容'),
		grep: makeEntry('内容搜索'),
		web_search: makeEntry('网页搜索'),
		ast_grep: makeEntry('结构化代码搜索'),
		lsp: makeEntry('语言服务'),
		memory_read: makeEntry('记忆读取'),
		goal: makeEntry('目标'),
	};
}

describe('分层灰度挂载（核心检索面留顶层）', () => {
	/** 代码智能/低频面挂载为设备；核心检索面留顶层 */
	it('ast_grep/lsp/memory_read/goal 挂载为设备；read/grep/web_search 留顶层', () => {
		const plan = computeXdevMountPlan({ tools: makeTierTools(), xdevEnabled: true });
		expect(plan.mounted.map((entry) => entry.name)).toEqual([
			'ast_grep',
			'lsp',
			'memory_read',
			'goal',
		]);
		expect(Object.keys(plan.topTools)).toEqual(['read', 'grep', 'web_search']);
	});

	/** 剩余外移面：debug/lsp_diagnostics/memory_read 移出顶层 */
	it('剩余低频面挂载为设备、核心检索面留在顶层', () => {
		const tools = {
			...makeTierTools(),
			debug: makeEntry('调试'),
			lsp_diagnostics: makeEntry('诊断'),
		};
		const plan = computeXdevMountPlan({ tools, xdevEnabled: true });
		expect(plan.mounted.map((entry) => entry.name)).toEqual([
			'ast_grep',
			'lsp',
			'memory_read',
			'goal',
			'debug',
			'lsp_diagnostics',
		]);
		for (const name of ['ast_grep', 'lsp', 'debug', 'lsp_diagnostics', 'memory_read', 'goal']) {
			expect(Object.keys(plan.topTools)).not.toContain(name);
		}
		// info 核心检索是主循环动作：grep 必须常驻顶层
		expect(Object.keys(plan.topTools)).toContain('grep');
	});

	/** 显式声明档位与档表兜底同效（装配侧 declaredModes 通路） */
	it('declaredModes discoverable 与档表兜底同效', () => {
		const plan = computeXdevMountPlan({
			tools: makeTierTools(),
			xdevEnabled: true,
			declaredModes: { ast_grep: 'discoverable' },
		});
		expect(plan.mounted.map((entry) => entry.name)).toEqual([
			'ast_grep',
			'lsp',
			'memory_read',
			'goal',
		]);
	});

	/** 键序不重排：顶层键 = 原集键序过滤；挂载名按原集序（前缀缓存字节稳定前提） */
	it('外移后剩余顶层键序保持不重排', () => {
		const beforeKeys = Object.keys(makeTierTools());
		const plan = computeXdevMountPlan({ tools: makeTierTools(), xdevEnabled: true });
		const removed = ['ast_grep', 'lsp', 'memory_read', 'goal'];
		// info 外移前后请求体前缀字节不变的断言方式：剩余键序的 JSON 序列化逐字节一致
		expect(JSON.stringify(Object.keys(plan.topTools))).toBe(
			JSON.stringify(beforeKeys.filter((name) => !removed.includes(name))),
		);
		expect(plan.removed).toEqual(removed);
	});

	/** 关闸回退：xdev 关闭时原集同引用（wire 工具段与现状逐字节一致） */
	it('灰度回退：关闭时档表工具留顶层（原集同引用）', () => {
		const tools = makeTierTools();
		const plan = computeXdevMountPlan({ tools, xdevEnabled: false });
		expect(plan.topTools).toBe(tools);
		expect(plan.mounted).toHaveLength(0);
		expect(plan.removed).toHaveLength(0);
	});
});
