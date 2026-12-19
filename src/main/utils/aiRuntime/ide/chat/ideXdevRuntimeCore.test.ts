import {
	applyXdevPermissionGate,
	buildXdevDocsSection,
	buildIdeXdevRuntime,
	consumeXdevMountNotice,
	getThreadXdevRuntime,
	onThreadEnded,
	registerThreadXdevRuntime,
	setActiveToolNameResolver,
	syncProcessSkills,
	toSessionXdevState,
	trackXdevMountDelta,
	clearThreadXdevRuntime,
	type IdeXdevRuntime,
} from './ideXdevRuntimeCore';
import { setProcessSkills } from './ideSkillUrlCore';
import { dispatchXdevTool, resolveXdevTool, xdevDocs } from './ideXdevCore';
import { makeXdevTool } from './ideXdevCore.testHelpers';
import { writeIdeXdevEnabled, readIdeXdevSettings } from './ideXdevSettingsCore';
import type { IdeToolEntryLike } from './ideXdevMountPlanCore';
import { z } from 'zod';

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
			'send_input',
			'mcp__fs__read_file',
			'mcp__fs__write_file',
		]);
		expect(Object.keys(runtime?.plan.topTools ?? {})).toEqual(['read', 'write', 'grep']);
		expect(runtime?.state.mountedNames.size).toBe(3);
		expect(runtime?.settings.enabled).toBe(true);
	});

	it('syncProcessSkills：无磁盘目录的插件内联正文技能生成内联元数据', () => {
		const metas = syncProcessSkills([
			{
				slug: 'computer-use',
				name: 'computer-use',
				description: '操作规范',
				content: '# computer-use 规则正文',
				hide: true,
			},
		]);
		expect(metas).toHaveLength(1);
		expect(metas[0]).toMatchObject({
			name: 'computer-use',
			description: '操作规范',
			inlineContent: '# computer-use 规则正文',
			hide: true,
		});
		expect(metas[0].filePath).toBeUndefined();
		expect(metas[0].baseDir).toBeUndefined();
		setProcessSkills([]);
	});

	it('Zod inputSchema 归一后 docs 渲染出参数 schema（不再为空对象）', () => {
		// 构造含 Zod inputSchema 的可挂载设备（模拟内置 browser_control 形态）
		const tools = makeTools();
		tools['send_input'] = {
			description: '发送输入',
			inputSchema: z.object({
				action: z.enum(['navigate', 'reload']).describe('动作'),
				timeoutMs: z.number().optional(),
			}),
			execute: async () => 'ok',
		};
		const runtime = buildIdeXdevRuntime(tools, { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		// 文档必须渲染出 action 枚举，而不是退化的空对象
		const docs = xdevDocs(runtime.state, 'send_input');
		expect(docs).toContain('navigate');
		expect(docs).toContain('reload');
		expect(docs).not.toContain('type Args = {};');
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

	it('docs 段：清单 + 目录 + promptDoc 面齐备', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		const section = buildXdevDocsSection(runtime);
		// info 清单段（发现主入口）
		expect(section).toContain('## xd:// 工具设备（同轮发现即调用）');
		expect(section).toContain('3 mounted tool devices.');
		expect(section).toContain('Read xd://<tool> for docs');
		// info catalog 默认：MCP 设备按 server 分组，逐工具名走 read xd:// 按需发现
		expect(section).not.toContain('## Additional devices (docs on demand)');
		expect(section).not.toContain('- xd://mcp__fs__read_file');
		expect(section).not.toContain('- xd://mcp__fs__write_file');
		expect(section).toContain('- mcp__fs__* — 2 tools');
		// info promptDoc 文档面（门禁默认：skill/rule 无技能规则不广告；mcp/local 恒在）
		expect(section).toContain('### 内部 URL 资源');
		expect(section).toContain('local://');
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

	it('docs 段：scheme 文档面只保留首行用法，压缩固定前缀', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-docs' });
		if (!runtime) throw new Error('runtime 缺失');
		const section = buildXdevDocsSection(runtime);
		expect(section).toContain('local://');
		expect(section).not.toContain('write local://<path>');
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
		expect(getThreadXdevRuntime('t-docs')?.plan.mounted.length).toBe(3);
		// info xdev 关闭登记（null）清理注册表
		registerThreadXdevRuntime('t-docs', null);
		expect(getThreadXdevRuntime('t-docs')).toBeUndefined();
		// info 无 threadId 不登记
		registerThreadXdevRuntime(undefined, runtime);
		expect(getThreadXdevRuntime(undefined)).toBeUndefined();
	});
});

describe('权限门时序 / 并集派发 / 会话结束清理', () => {
	afterEach(() => {
		setActiveToolNameResolver(undefined);
		clearThreadXdevRuntime('t-gate');
		clearThreadXdevRuntime('t-end');
	});

	it('applyXdevPermissionGate：快照前赋值，门进入会话形状并包装执行', async () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-gate' });
		if (!runtime) throw new Error('runtime 缺失');
		// info 快照先于装配：门未装时快照不带 decorateExecution
		expect(toSessionXdevState(runtime, 't-gate').decorateExecution).toBeUndefined();
		const applied = applyXdevPermissionGate(runtime, (tool) =>
			tool.name === 'mcp__fs__read_file' ? { ...tool, execute: async () => ({ text: 'gated' }) } : tool,
		);
		expect(applied).toBe(true);
		expect(toSessionXdevState(runtime, 't-gate').decorateExecution).toBeDefined();
		// info 门确实包装执行：目标设备走门，其余设备原样
		const gated = await dispatchXdevTool(runtime.state, 'mcp__fs__read_file', '{}');
		expect(gated.result.text).toBe('gated');
		const untouched = await dispatchXdevTool(runtime.state, 'mcp__fs__write_file', '{}');
		expect(untouched.result.text).not.toBe('gated');
	});

	it('applyXdevPermissionGate：空运行时或空门不赋值', () => {
		expect(applyXdevPermissionGate(null, (tool) => tool)).toBe(false);
		expect(applyXdevPermissionGate(undefined, (tool) => tool)).toBe(false);
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-gate' });
		if (!runtime) throw new Error('runtime 缺失');
		expect(applyXdevPermissionGate(runtime, undefined)).toBe(false);
		expect(runtime.state.decorateExecution).toBeUndefined();
	});

	it('会话顶层激活工具全量并入派发并集（bash/edit/run_command），档位与直调审批同源', async () => {
		const tools: Record<string, unknown> = {
			...makeTools(),
			bash: { description: '执行 shell 命令', execute: async () => 'bash-ok', needsApproval: true },
			edit: { description: '编辑文件', execute: async () => 'edit-ok' },
			run_command: { description: '执行命令', execute: async () => 'run-ok' },
		};
		const runtime = buildIdeXdevRuntime(tools, { threadId: 't-gate' });
		if (!runtime) throw new Error('runtime 缺失');
		// info 顶层工具不在挂载集，但激活并集可达
		expect(runtime.state.mountedNames.has('bash')).toBe(false);
		expect(runtime.state.isActive('bash')).toBe(true);
		expect(runtime.state.isActive('edit')).toBe(true);
		expect(resolveXdevTool(runtime.state, 'bash')).toBeDefined();
		// info 档位与直调审批同口径：needsApproval=true → write；副作用内建兜底
		// info 命令族 → exec、只读模式剥离名单（edit/write）→ write，均不回落 read
		expect(runtime.state.tools.get('bash')?.approvalTier?.({})).toBe('write');
		expect(runtime.state.tools.get('edit')?.approvalTier?.({})).toBe('write');
		expect(runtime.state.tools.get('run_command')?.approvalTier?.({})).toBe('exec');
		const executed = await dispatchXdevTool(runtime.state, 'bash', '{}');
		expect(executed.result.isError).toBeUndefined();
		expect(executed.result.text).toBe('bash-ok');
		// info 未激活名仍诚实拒绝
		const missing = await dispatchXdevTool(runtime.state, 'no_such_tool', '{}');
		expect(missing.result.isError).toBe(true);
	});

	it('setActiveToolNameResolver：装配后回填的会话工具实时并入激活集', async () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-gate' });
		if (!runtime) throw new Error('runtime 缺失');
		expect(runtime.state.isActive('backfill_tool')).toBe(false);
		setActiveToolNameResolver((threadId) => (threadId === 't-gate' ? ['backfill_tool'] : []));
		try {
			// info 实时判定：装配后回填的名字即刻激活
			expect(runtime.state.isActive('backfill_tool')).toBe(true);
			expect(runtime.state.isActive('other_tool')).toBe(false);
			// info 实例补入会话映射后即可派发
			runtime.state.tools.set('backfill_tool', {
				name: 'backfill_tool',
				description: '装配后回填的会话工具',
				jsonSchema: { type: 'object' },
				execute: async () => ({ text: 'backfilled' }),
			});
			const executed = await dispatchXdevTool(runtime.state, 'backfill_tool', '{}');
			expect(executed.result.text).toBe('backfilled');
		} finally {
			setActiveToolNameResolver(undefined);
		}
		expect(runtime.state.isActive('backfill_tool')).toBe(false);
	});

	it('docs 段：MCP 设备按 server 分组，逐工具清单走 read xd://', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-gate' });
		if (!runtime) throw new Error('runtime 缺失');
		const section = buildXdevDocsSection(runtime);
		// info MCP 设备不再逐条展开，只保留 server 分组计数
		expect(section).not.toContain('- xd://mcp__fs__read_file');
		expect(section).not.toContain('- xd://mcp__fs__write_file');
		expect(section).toContain('- mcp__fs__* — 2 tools');
		// info 完整工具名与映射按需经 read xd:// 获取
		expect(section).toContain('Read xd:// for the full catalog');
	});

	it('onThreadEnded：一并回收线程运行时与 notice 状态', () => {
		const runtime = buildIdeXdevRuntime(makeTools(), { threadId: 't-end' });
		if (!runtime) throw new Error('runtime 缺失');
		registerThreadXdevRuntime('t-end', runtime);
		trackXdevMountDelta('t-end', new Set(['mcp__fs__read_file']), new Set());
		// info 运行时在位：净变化可消费
		expect(consumeXdevMountNotice('t-end')).not.toBeNull();
		// info 重新产生净变化后触发会话结束缝
		trackXdevMountDelta('t-end', new Set(['mcp__fs__write_file']), new Set());
		onThreadEnded('t-end');
		expect(getThreadXdevRuntime('t-end')).toBeUndefined();
		expect(consumeXdevMountNotice('t-end')).toBeNull();
		// info 无 threadId 不抛错
		expect(() => onThreadEnded(undefined)).not.toThrow();
	});
});
