import { computeXdevMountPlan, projectMcpXdevGuidance, toXdevToolInstance } from './ideXdevMountPlanCore';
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

	it('MCP 路由投影：mcp__ 设备映射行；无 MCP 设备空串', () => {
		const guidance = projectMcpXdevGuidance(['mcp__fs__read_file', 'mcp__fs__write_file', 'ext_scanner']);
		expect(guidance).toContain('- mcp__fs__read_file → xd://mcp__fs__read_file');
		expect(guidance).toContain('write xd://<工具名>');
		expect(projectMcpXdevGuidance(['ext_scanner'])).toBe('');
	});

	it('MCP 路由投影：64 条 / 4000 字符上限截断并注明总数', () => {
		const many = Array.from({ length: 80 }, (_, index) => `mcp__srv${index}__tool`);
		const guidance = projectMcpXdevGuidance(many);
		expect(guidance).toContain('80 个');
		expect(guidance).toContain('其余 16 个见 read xd:// 清单');
		// info 单行超长场景：4000 字符截断
		const hugeName = `mcp__${'x'.repeat(300)}__tool`;
		const charCapped = projectMcpXdevGuidance(Array.from({ length: 20 }, () => hugeName));
		expect(charCapped.length).toBeLessThan(6000);
	});
});
