import { buildXdevDocsSection, buildIdeXdevRuntime, registerThreadXdevRuntime, getThreadXdevRuntime, clearThreadXdevRuntime, toSessionXdevState, type IdeXdevRuntime } from './ideXdevRuntimeCore';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import { writeIdeXdevEnabled, readIdeXdevSettings } from './ideXdevSettingsCore';
import type { IdeToolEntryLike } from './ideXdevMountPlanCore';

/** 构建装配工具集（essential + mcp + 扩展） */
function makeTools(): Record<string, unknown> {
	const entry = (description: string): IdeToolEntryLike => ({ description, execute: async () => 'ok' });
	return {
		read: entry('读取文件'),
		write: entry('写入文件'),
		grep: entry('内容搜索'),
		send_input: entry('子代理输入'),
		'mcp__fs__read_file': entry('MCP 文件读取'),
		'mcp__fs__write_file': entry('MCP 文件写入'),
	};
}

describe('xd 装配运行时与 docs 段', () => {
	afterEach(() => {
		clearThreadXdevRuntime('t-docs');
	});

	it('runtime：discoverable 挂载 + MCP 投影产出；state 可派发', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { workspaceRoot: 'D:/r', threadId: 't-docs' });
		expect(runtime).not.toBeNull();
		expect(runtime?.plan.mounted.map((entry) => entry.name)).toEqual([
			'mcp__fs__read_file',
			'mcp__fs__write_file',
		]);
		expect(Object.keys(runtime?.plan.topTools ?? {})).toEqual(['read', 'write', 'grep', 'send_input']);
		expect(runtime?.mcpGuidance).toContain('mcp__fs__read_file → xd://mcp__fs__read_file');
		expect(runtime?.state.mountedNames.size).toBe(2);
		expect(runtime?.settings.enabled).toBe(true);
	});

	it('灰度：xdev 关闭返回 null（顶层原集保持）', () => {
		writeIdeXdevEnabled(false);
		try {
			const runtime = buildIdeXdevRuntime(makeTools(), { workspaceRoot: 'D:/r', threadId: 't-docs' });
			expect(runtime).toBeNull();
		} finally {
			writeIdeXdevEnabled(true);
		}
		expect(readIdeXdevSettings().enabled).toBe(true);
	});

	it('docs 段：清单 + 目录 + promptDoc 面 + MCP 投影四段齐备', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		const section = buildXdevDocsSection(runtime);
		// info 清单段（发现主入口）
		expect(section).toContain('## xd:// 工具设备（同轮发现即调用）');
		expect(section).toContain('2 mounted tool devices.');
		expect(section).toContain('Read xd://<tool> for docs');
		// info catalog 默认：单行目录段
		expect(section).toContain('## Additional devices (docs on demand)');
		// info promptDoc 文档面（门禁默认：skill/rule 无技能规则不广告；mcp/local 恒在）
		expect(section).toContain('### 内部 URL 资源');
		expect(section).toContain('local://');
		// info MCP 路由投影
		expect(section).toContain('### MCP 路由');
		expect(section).toContain('→ xd://mcp__fs__write_file');
	});

	it('docs 段：空挂载仅出 scheme 文档面（skill:// 等不依赖设备）；无设备清单', () => {
		const tools = { read: makeXdevTool({ name: 'read' }) as unknown as IdeToolEntryLike };
		const runtime = buildIdeXdevRuntime(tools, { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		// info read 是传输工具：全 essential 集零挂载 → 无设备清单/目录段
		const section = buildXdevDocsSection(runtime);
		expect(section).not.toContain('## xd:// 工具设备');
		expect(section).not.toContain('Additional devices');
		// info scheme 文档面恒产（mcp://local:// 等无门禁 scheme 不依赖设备挂载）
		expect(section).toContain('### 内部 URL 资源');
		expect(section).toContain('local://');
	});

	it('docs 段：inline 模式内联设备文档（预算由 xdevCore 常量约束）', () => {
		const tools = makeTools();
		const runtime = buildIdeXdevRuntime(tools, { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		// info 翻转 docs 模式重算
		runtime.settings.docsMode = 'inline';
		const section = buildXdevDocsSection(runtime);
		expect(section).toContain('## mcp__fs__read_file');
		expect(section).toContain('type Args =');
	});

	it('docs 段：cfg:// 文档面按会话交互事实广告（主会话有/子代理无）', () => {
		const mainRuntime = buildIdeXdevRuntime(makeTools(), {
			threadId: 't-docs',
			sessionFacts: { hasInteractiveUi: true, isSubagent: false },
		});
		if (!mainRuntime) throw new Error('runtime 缺失');
		expect(buildXdevDocsSection(mainRuntime)).toContain('cfg://');
		const subRuntime = buildIdeXdevRuntime(makeTools(), {
			threadId: 't-docs',
			sessionFacts: { hasInteractiveUi: true, isSubagent: true },
		});
		if (!subRuntime) throw new Error('runtime 缺失');
		expect(buildXdevDocsSection(subRuntime)).not.toContain('cfg://');
	});

	it('toSessionXdevState 透传 decorateExecution', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		const decorator = (tool: unknown): unknown => tool;
		runtime.state.decorateExecution = decorator as never;
		const sessionState = toSessionXdevState(runtime, 't-docs');
		expect(sessionState.decorateExecution).toBe(decorator);
		expect(sessionState.threadId).toBe('t-docs');
	});

	it('轮次注册表：register/get/clear 生命周期', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-docs' }) as IdeXdevRuntime;
		registerThreadXdevRuntime('t-docs', runtime);
		expect(getThreadXdevRuntime('t-docs')?.plan.mounted.length).toBe(2);
		// info xdev 关闭登记（null）清理注册表
		registerThreadXdevRuntime('t-docs', null);
		expect(getThreadXdevRuntime('t-docs')).toBeUndefined();
		// info 无 threadId 不登记
		registerThreadXdevRuntime(undefined, runtime);
		expect(getThreadXdevRuntime(undefined)).toBeUndefined();
	});
});
