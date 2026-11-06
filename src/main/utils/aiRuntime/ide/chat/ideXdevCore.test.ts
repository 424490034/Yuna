import { IDE_URL_SCHEME, makeXdevTool } from './ideXdevCore.testHelpers';
import {
	dispatchXdevTool,
	planXdevPromptDocs,
	renderXdevPromptDocs,
	resolveMountedXdevExecutable,
	resolveXdevExecutableForDispatch,
	resolveXdevTool,
	schemaDeclaresIntentField,
	setLenientArgValidation,
	setReadOnlyHintResolver,
	setThirdPartyToolDetector,
	validateDeviceArgs,
	xdevDocs,
	xdevDocsFor,
	xdevEntries,
	xdevListing,
	xdevPromptListing,
	XDEV_DOCS_TOTAL_BUDGET,
	XdevState,
} from './ideXdevCore';

/** 构建测试设备状态（两内置 + 一外部挂载设备） */
function makeState(extra?: Partial<XdevState>): XdevState {
	const tools = new Map([
		['memory_search', makeXdevTool({ name: 'memory_search' })],
		['file_scan', makeXdevTool({ name: 'file_scan' })],
		['ext_tool', makeXdevTool({ name: 'ext_tool', builtin: false, description: '外部工具描述'.repeat(40) })],
	]);
	return {
		tools,
		mountedNames: new Set(['memory_search', 'file_scan', 'ext_tool']),
		builtInNames: new Set(['memory_search', 'file_scan']),
		isActive: () => false,
		...extra,
	};
}

describe('xd 设备核心', () => {
	it('清单格式：xd:// 前缀 + padEnd(14) + 摘要；外部描述 200 字节截断', () => {
		const listing = xdevListing(makeState());
		expect(listing).toContain('3 mounted tool devices.');
		expect(listing).toMatch(/xd:\/\/memory_search\s+按文件名读取记忆正文/);
		// info 外部设备摘要是第三方元数据：消毒 + 截断（远小于原描述）
		const extLine = listing.split('\n').find((line) => line.includes('ext_tool'));
		expect(extLine).toBeDefined();
		expect((extLine ?? '').length).toBeLessThan(260);
	});

	it('system 段清单：非 MCP 保留短摘要，MCP 按 server 分组', () => {
		const mcpTools = new Map([
			['read', makeXdevTool({ name: 'read' })],
			['mcp__fs__read_file', makeXdevTool({ name: 'mcp__fs__read_file' })],
			['mcp__fs__write_file', makeXdevTool({ name: 'mcp__fs__write_file' })],
		]);
		const state = makeState({
			tools: mcpTools,
			mountedNames: new Set(['read', 'mcp__fs__read_file', 'mcp__fs__write_file']),
			builtInNames: new Set(['read']),
		});
		const listing = xdevPromptListing(state);
		expect(listing).toContain('3 mounted tool devices');
		expect(listing).toContain('- xd://read');
		expect(listing).toContain('- mcp__fs__* — 2 tools');
		expect(listing).not.toContain('xd://mcp__fs__read_file');
	});

	it('文档格式：标题 + Schema 代码块 + 执行指引', () => {
		const docs = xdevDocs(makeState(), 'memory_search');
		expect(docs).toContain('# memory_search');
		expect(docs).toContain('## Schema');
		expect(docs).toContain('type Args =');
		expect(docs).toContain('Execute by writing JSON to xd://memory_search.');
	});

	it('并集语义：active 但未 mounted 的工具可解析（清单仅列 mounted）', () => {
		const state = makeState({
			mountedNames: new Set(['memory_search']),
			isActive: (name) => name === 'file_scan',
		});
		expect(resolveXdevTool(state, 'file_scan')).toBeDefined();
		expect(resolveXdevTool(state, 'ext_tool')).toBeUndefined();
		// info 清单仅列 mounted
		expect(xdevListing(state)).toContain('1 mounted tool devices.');
	});

	it('清单字节稳定：挂载集合相同而插入顺序不同时清单一致（护 system 前缀缓存）', () => {
		const base = makeState();
		const reordered = makeState({
			mountedNames: new Set(['ext_tool', 'memory_search', 'file_scan']),
		});
		expect(xdevListing(reordered)).toBe(xdevListing(base));
	});

	it('未激活设备解析报错并列出挂载清单', async () => {
		const result = await dispatchXdevTool(makeState(), 'nope', '{}');
		expect(result.result.isError).toBe(true);
		expect(result.result.text).toContain('No such tool');
		expect(result.result.text).toContain('memory_search');
	});

	it('help 分流三形态（空/?/help）', async () => {
		for (const content of ['', '?', 'help', '  ?  ']) {
			const result = await dispatchXdevTool(makeState(), 'memory_search', content);
			expect(result.xdev.mode).toBe('help');
			expect(result.result.text).toContain('# memory_search');
		}
	});

	it('合法 JSON args 执行成功', async () => {
		const result = await dispatchXdevTool(makeState(), 'memory_search', '{"filename":"a.md"}');
		expect(result.xdev.mode).toBe('execute');
		expect(result.result.isError).toBeUndefined();
		expect(result.result.text).toContain('a.md');
		expect(result.xdev.args).toEqual({ filename: 'a.md' });
	});

	it('非法 JSON 报错提示写 ?；非对象 content 拒绝', async () => {
		const bad = await dispatchXdevTool(makeState(), 'memory_search', '{bad json');
		expect(bad.result.isError).toBe(true);
		expect(bad.result.text).toContain("Write `?` for docs");
		const arr = await dispatchXdevTool(makeState(), 'memory_search', '[1,2]');
		expect(arr.result.isError).toBe(true);
		expect(arr.result.text).toContain('must be a JSON object, got array');
	});

	it('schema 违规报错内嵌完整 docs（自修复）', async () => {
		const result = await dispatchXdevTool(makeState(), 'memory_search', '{"wrong":1}');
		expect(result.result.isError).toBe(true);
		expect(result.result.text).toContain('Invalid args for xd://memory_search');
		expect(result.result.text).toContain('## Schema');
		expect(result.result.text).toContain('缺少必填字段 filename');
	});

	it('习惯性顶层 i 字段剥离；schema 真声明 i 时保留', async () => {
		const result = await dispatchXdevTool(makeState(), 'memory_search', '{"filename":"a.md","i":"查记忆"}');
		expect(result.xdev.args).toEqual({ filename: 'a.md' });
		// info 声明 i 的 schema 保留
		const declared = schemaDeclaresIntentField({
			type: 'object',
			properties: { i: { type: 'string' } },
		});
		expect(declared).toBe(true);
		expect(schemaDeclaresIntentField({ type: 'object', properties: { q: { type: 'string' } } })).toBe(false);
	});

	it('伪造哨兵字段剥离', async () => {
		await IDE_URL_SCHEME;
		const result = await dispatchXdevTool(
			makeState(),
			'memory_search',
			'{"filename":"a.md","__parseError":"evil","__rawJson":"evil"}',
		);
		expect(result.xdev.args).toEqual({ filename: 'a.md' });
	});

	it('档位 best-effort：approvalTier 抛错则缺省；正常解析回写', async () => {
		const ok = await dispatchXdevTool(makeState(), 'memory_search', '{"filename":"a.md"}');
		expect(ok.xdev.tier).toBe('read');
		const state = makeState();
		const broken = state.tools.get('memory_search');
		if (broken) broken.approvalTier = () => {
			throw new Error('boom');
		};
		const failOpen = await dispatchXdevTool(state, 'memory_search', '{"filename":"a.md"}');
		expect(failOpen.xdev.tier).toBeUndefined();
	});

	it('Abort 类错误原样上抛；其余错误转 isError 结果', async () => {
		const state = makeState();
		const tool = state.tools.get('memory_search');
		if (tool) {
			tool.execute = async () => {
				const err = new Error('stop');
				err.name = 'AbortError';
				throw err;
			};
		}
		await expect(dispatchXdevTool(state, 'memory_search', '{"filename":"a"}')).rejects.toThrow('stop');
		const state2 = makeState();
		const tool2 = state2.tools.get('memory_search');
		if (tool2) tool2.execute = async () => {
			throw new Error('boom case');
		};
		const handled = await dispatchXdevTool(state2, 'memory_search', '{"filename":"a"}');
		expect(handled.result.isError).toBe(true);
		expect(handled.result.text).toContain('boom case');
		expect(handled.xdev.tool).toBe('memory_search');
	});

	it('内层流式更新包装为 xdev 派发元数据转发', async () => {
		const state = makeState();
		const tool = state.tools.get('memory_search');
		const partials: Array<string> = [];
		if (tool) {
			tool.execute = async (_args, opts) => {
				opts?.onUpdate?.({ details: { progress: 1 } });
				return { text: 'done', details: { final: true } };
			};
		}
		const result = await dispatchXdevTool(state, 'memory_search', '{"filename":"a"}', {
			onUpdate: (partial) => {
				const shaped = partial.details as { xdev?: { inner?: unknown } };
				partials.push(JSON.stringify(shaped?.xdev?.inner));
			},
		});
		expect(partials[0]).toContain('progress');
		expect(result.xdev.inner).toEqual({ final: true });
	});

	it('docs 计划：catalog 模式全落目录；inline 全内联（外部描述截 200 不落目录）', () => {
		const state = makeState();
		const catalog = planXdevPromptDocs(state, 'catalog');
		expect(catalog.sections).toHaveLength(0);
		expect(catalog.catalog.size).toBe(3);
		const inline = planXdevPromptDocs(state, 'inline');
		// info inline 模式全部内联；外部设备描述按 200 字节截断但不落目录
		expect(inline.sections).toHaveLength(3);
		expect(inline.catalog.size).toBe(0);
		// info 段序按设备名排序（护缓存头稳定）：按内容定位而非位置索引
		const extSection = inline.sections.find((section) =>
			String(section).includes('ext_tool'),
		);
		expect(extSection).toContain('(full docs: read xd://ext_tool)');
		// info 渲染无目录段（全内联时无 Additional devices）
		const rendered = renderXdevPromptDocs(inline);
		expect(rendered).not.toContain('## Additional devices (docs on demand)');
	});

	it('docs 计划：listedElsewhere（第 3 参）设备不出目录行', () => {
		const state = makeState();
		const plan = planXdevPromptDocs(state, 'catalog');
		const rendered = renderXdevPromptDocs(plan, undefined, new Set(['ext_tool']));
		expect(rendered).not.toContain('xd://ext_tool');
		expect(rendered).toContain('xd://memory_search');
	});

	it('docs 计划：routedCatalogNames（第 2 参）设备不出目录行（MCP 路由清单去重）', () => {
		const state = makeState();
		const plan = planXdevPromptDocs(state, 'catalog');
		const rendered = renderXdevPromptDocs(plan, new Set(['memory_search']));
		expect(rendered).not.toContain('xd://memory_search');
		expect(rendered).toContain('xd://ext_tool');
		// info 两个去重来源并存时均生效
		const both = renderXdevPromptDocs(plan, new Set(['memory_search']), new Set(['ext_tool']));
		expect(both).not.toContain('xd://memory_search');
		expect(both).not.toContain('xd://ext_tool');
	});

	it('内置单设备文档超 10_000 上限落目录（外部设备描述先截 200 不会超限）', () => {
		// info huge 为内置（无描述截断），18000 字符描述使 docs 超单设备上限
		const tools = new Map([
			['huge', makeXdevTool({ name: 'huge', description: '长描述'.repeat(6000) })],
			['tiny', makeXdevTool({ name: 'tiny' })],
		]);
		const state: XdevState = {
			tools,
			mountedNames: new Set(['huge', 'tiny']),
			builtInNames: new Set(['huge', 'tiny']),
			isActive: () => false,
		};
		const plan = planXdevPromptDocs(state, 'inline');
		expect(plan.sections.map((section) => (section.includes('tiny') ? 'tiny' : 'huge'))).toEqual(['tiny']);
		expect(plan.catalog.has('huge')).toBe(true);
	});

	it('总量预算 48_000 截断：后续设备落目录', () => {
		const tools = new Map<string, ReturnType<typeof makeXdevTool>>();
		const names: string[] = [];
		for (let i = 0; i < 20; i++) {
			const name = `dev_${i}`;
			names.push(name);
			tools.set(name, makeXdevTool({ name, description: `设备${i}。`.padEnd(3000, '填充') }));
		}
		const state: XdevState = {
			tools,
			mountedNames: new Set(names),
			builtInNames: new Set(names),
			isActive: () => false,
		};
		const plan = planXdevPromptDocs(state, 'inline');
		const totalSections = plan.sections.join('').length;
		expect(totalSections).toBeLessThanOrEqual(XDEV_DOCS_TOTAL_BUDGET);
		expect(plan.catalog.size).toBeGreaterThan(0);
	});

	it('xdevDocsFor：按名单产出文档并守预算', () => {
		const state = makeState();
		const docs = xdevDocsFor(state, ['memory_search'], 'inline');
		expect(docs).toContain('## memory_search');
		const empty = xdevDocsFor(state, ['ext_tool'], 'builtins');
		expect(empty).toBe('');
	});

	it('xdevEntries：dynamic 标记驱动外部摘要截断', () => {
		const entries = xdevEntries(makeState());
		const ext = entries.find((entry) => entry.name === 'ext_tool');
		expect(ext?.dynamic).toBe(true);
		const builtin = entries.find((entry) => entry.name === 'memory_search');
		expect(builtin?.dynamic).toBe(false);
	});

	it('validateDeviceArgs：嵌套对象与数组递归校验', () => {
		const schema = {
			type: 'object',
			properties: {
				files: { type: 'array', items: { type: 'string' } },
				nested: { type: 'object', properties: { deep: { type: 'number' } }, required: ['deep'] },
			},
			required: ['files'],
		};
		expect(validateDeviceArgs(schema, { files: ['a'] }).ok).toBe(true);
		expect(validateDeviceArgs(schema, { nested: {} }).ok).toBe(false);
		expect(validateDeviceArgs(schema, { files: 'not-array' }).ok).toBe(false);
		expect(validateDeviceArgs(schema, { files: [1] }).ok).toBe(false);
	});
});

/**
 * 构建分层灰度设备状态（ast_grep 形态：inputSchema 为 AI SDK Schema 包装，
 * 与 IDE 原生条目装配产物同构——jsonSchema + validate 双持有）。
 * @returns 设备状态
 */
function makeTierDeviceState(): XdevState {
	const device = {
		name: 'ast_grep',
		description: 'Structural code search via ast-grep.',
		jsonSchema: {
			jsonSchema: {
				type: 'object',
				properties: { pat: { type: 'string', description: 'AST pattern' } },
				required: ['pat'],
			},
			validate: () => ({ success: true as const, value: {} }),
		},
		execute: async (args: unknown) => ({
			text: `matches for ${String((args as { pat?: string }).pat ?? '')}`,
		}),
		approvalTier: () => 'read' as const,
	};
	return {
		tools: new Map([['ast_grep', device]]),
		mountedNames: new Set(['ast_grep']),
		builtInNames: new Set(['ast_grep']),
		isActive: () => false,
	};
}

describe('分层灰度设备（schema 包装解包 + 同轮发现可达）', () => {
	/** 补缺：AI SDK Schema 包装（jsonSchema/validate 双持有）解包为裸 JSON Schema */
	it('设备 docs 按解包后 schema 渲染（真实参数形态而非 unknown）', () => {
		const docs = xdevDocs(makeTierDeviceState(), 'ast_grep');
		expect(docs).toContain('type Args = {');
		expect(docs).toContain('pat');
		expect(docs).not.toContain('type Args = unknown');
	});

	/** 设备 args 校验消费解包后 schema：违规可拦截（包装态下校验为空转） */
	it('validateDeviceArgs 解包包装 schema 后校验', () => {
		const wrapped = {
			jsonSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
			validate: () => ({ success: true as const, value: {} }),
		};
		expect(validateDeviceArgs(wrapped, { q: 'x' }).ok).toBe(true);
		expect(validateDeviceArgs(wrapped, {}).ok).toBe(false);
		// info 裸 schema 行为不变（解包幂等）
		expect(validateDeviceArgs({ type: 'object', required: ['q'] }, {}).ok).toBe(false);
	});

	/** 同轮发现闭环：清单列出 → 文档可读 → write 派发执行成功 */
	it('发现→文档→执行同轮闭环', async () => {
		const state = makeTierDeviceState();
		// info 发现：read xd:// 清单列出挂载设备
		const listing = xdevListing(state);
		expect(listing).toContain('1 mounted tool devices.');
		expect(listing).toMatch(/xd:\/\/ast_grep\s+Structural code search/);
		// info 文档：read xd://ast_grep 渲染 docs + schema
		expect(xdevDocs(state, 'ast_grep')).toContain('## Schema');
		// info 执行：write xd://ast_grep 同轮派发
		const result = await dispatchXdevTool(state, 'ast_grep', JSON.stringify({ pat: 'foo($A)' }));
		expect(result.xdev.mode).toBe('execute');
		expect(result.result.isError).toBeUndefined();
		expect(result.result.text).toContain('foo($A)');
	});

	/** 直调回归收口：清单携带发现入口指引（系统段文案断言） */
	it('清单含直调回归发现入口指引', () => {
		const listing = xdevListing(makeTierDeviceState());
		expect(listing).toContain('absent from this turn');
		expect(listing).toContain('read xd://');
		expect(listing).toContain('write xd://<tool>');
	});

	/** 清单页脚与派发范围一致（挂载 ∪ 顶层激活，文案不夸大也不缩小） */
	it('清单页脚声明顶层激活工具同域派发', () => {
		const listing = xdevListing(makeTierDeviceState());
		expect(listing).toContain('Mounted devices and every tool active at the top level this turn');
	});
});

describe('执行装饰器接线（decorateExecution）', () => {
	it('resolveMountedXdevExecutable 仅挂载集命中并应用装饰器', () => {
		const calls: string[] = [];
		const state = makeState({
			decorateExecution: (tool) => {
				calls.push(tool.name);
				return { ...tool, execute: async () => ({ text: 'decorated' }) };
			},
		});
		expect(resolveMountedXdevExecutable(state, 'memory_search')?.name).toBe('memory_search');
		expect(calls).toEqual(['memory_search']);
		// info 未挂载名不命中
		expect(resolveMountedXdevExecutable(state, 'nope')).toBeUndefined();
	});

	it('dispatchXdevTool 执行经装饰器（装饰器调用一次且结果生效）', async () => {
		let decorateCount = 0;
		const state = makeState({
			decorateExecution: (tool) => {
				decorateCount += 1;
				return { ...tool, execute: async () => ({ text: 'gated-ok' }) };
			},
		});
		const { result } = await dispatchXdevTool(state, 'memory_search', JSON.stringify({ filename: 'a' }));
		expect(decorateCount).toBe(1);
		expect(result.text).toBe('gated-ok');
	});

	it('无装饰器时按原实例执行', async () => {
		const state = makeState();
		const { result } = await dispatchXdevTool(state, 'memory_search', JSON.stringify({ filename: 'a' }));
		expect(result.text).toContain('read memory');
	});
});

describe('派发可执行实例与顶层激活并集', () => {
	/** 构造「挂载 ∪ 顶层激活」并存的状态（file_scan 挂载、bash 仅顶层激活） */
	function makeUnionState(): XdevState {
		return {
			tools: new Map([
				['file_scan', makeXdevTool({ name: 'file_scan' })],
				['bash', makeXdevTool({ name: 'bash' })],
			]),
			mountedNames: new Set(['file_scan']),
			builtInNames: new Set(['file_scan', 'bash']),
			isActive: (name) => name === 'bash',
		};
	}

	it('resolveXdevExecutableForDispatch：挂载 ∪ 激活命中并逐次应用装饰器', () => {
		const state = makeUnionState();
		const calls: string[] = [];
		state.decorateExecution = (tool) => {
			calls.push(tool.name);
			return { ...tool, execute: async () => ({ text: 'gated' }) };
		};
		expect(resolveXdevExecutableForDispatch(state, 'file_scan')?.name).toBe('file_scan');
		expect(resolveXdevExecutableForDispatch(state, 'bash')?.name).toBe('bash');
		// info 可带 xd:// 前缀（调用方常持原始 URL），前缀归一后同样过门
		expect(resolveXdevExecutableForDispatch(state, 'xd://bash')?.name).toBe('bash');
		expect(calls).toEqual(['file_scan', 'bash', 'bash']);
		expect(resolveXdevExecutableForDispatch(state, 'nope')).toBeUndefined();
	});

	it('resolveXdevExecutableForDispatch：无装饰器返回原实例', () => {
		const state = makeUnionState();
		expect(resolveXdevExecutableForDispatch(state, 'bash')).toBe(state.tools.get('bash'));
	});

	it('顶层激活工具（未挂载）可经 xd:// 读文档与派发，未激活名诚实拒绝', async () => {
		const state = makeUnionState();
		expect(xdevListing(state)).toContain('1 mounted tool devices.');
		expect(xdevDocs(state, 'bash')).toContain('# bash');
		const executed = await dispatchXdevTool(state, 'bash', JSON.stringify({ filename: 'a' }));
		expect(executed.xdev.mode).toBe('execute');
		expect(executed.result.isError).toBeUndefined();
		const missing = await dispatchXdevTool(state, 'grep', '{}');
		expect(missing.result.isError).toBe(true);
		expect(missing.result.text).toContain('No such tool');
	});
});

describe('第三方元数据判定（setThirdPartyToolDetector）', () => {
	/** 长描述的内置设备（缺省按第一方不截断） */
	function makeBuiltinState(): XdevState {
		return {
			tools: new Map([['plug_in', makeXdevTool({ name: 'plug_in', description: 'x'.repeat(500) })]]),
			mountedNames: new Set(['plug_in']),
			builtInNames: new Set(['plug_in']),
			isActive: () => false,
		};
	}

	it('缺省按内置名单判定（第一方不截断、非 dynamic）', () => {
		const entries = xdevEntries(makeBuiltinState());
		expect(entries[0]?.dynamic).toBe(false);
		expect((entries[0]?.summary ?? '').length).toBe(500);
	});

	it('探测命中：截断 200 字节并标 dynamic（清单/目录/文档一致）', () => {
		setThirdPartyToolDetector((toolName) => toolName === 'plug_in');
		try {
			const entries = xdevEntries(makeBuiltinState());
			expect(entries[0]?.dynamic).toBe(true);
			expect((entries[0]?.summary ?? '').length).toBeLessThan(210);
			const plan = planXdevPromptDocs(makeBuiltinState(), 'catalog');
			expect((plan.catalog.get('plug_in') ?? '').length).toBeLessThan(210);
			const line = xdevListing(makeBuiltinState()).split('\n').find((row) => row.includes('plug_in'));
			expect((line ?? '').length).toBeLessThan(260);
		} finally {
			setThirdPartyToolDetector(undefined);
		}
		// info 复位后回到第一方判定
		expect(xdevEntries(makeBuiltinState())[0]?.dynamic).toBe(false);
	});
});

describe('schema 校验增强与宽松逃生口', () => {
	/** 覆盖 min/max 与 pattern 的轻量 schema */
	const SCHEMA = {
		type: 'object',
		properties: {
			count: { type: 'number', minimum: 10, maximum: 20 },
			label: { type: 'string', minLength: 2, maxLength: 4, pattern: '^[a-z]+$' },
		},
	};

	it('严格路径：minimum/maximum/minLength/maxLength/pattern 违规均拦截', () => {
		expect(validateDeviceArgs(SCHEMA, { count: 9 }).ok).toBe(false);
		expect(validateDeviceArgs(SCHEMA, { count: 21 }).ok).toBe(false);
		expect(validateDeviceArgs(SCHEMA, { count: 15 }).ok).toBe(true);
		expect(validateDeviceArgs(SCHEMA, { label: 'a' }).ok).toBe(false);
		expect(validateDeviceArgs(SCHEMA, { label: 'abcde' }).ok).toBe(false);
		expect(validateDeviceArgs(SCHEMA, { label: 'AB' }).ok).toBe(false);
		expect(validateDeviceArgs(SCHEMA, { label: 'ab' }).ok).toBe(true);
	});

	it('宽松路径：命中跳过 schema 校验放行原始 args，畸形 JSON 仍拒', async () => {
		const strict = await dispatchXdevTool(makeState(), 'memory_search', '{}');
		expect(strict.result.isError).toBe(true);
		expect(strict.result.text).toContain('缺少必填字段');
		setLenientArgValidation((toolName) => toolName === 'memory_search');
		try {
			const loose = await dispatchXdevTool(makeState(), 'memory_search', '{"unexpected":1}');
			expect(loose.result.isError).toBeUndefined();
			expect(loose.xdev.args).toEqual({ unexpected: 1 });
			const malformed = await dispatchXdevTool(makeState(), 'memory_search', '{bad');
			expect(malformed.result.isError).toBe(true);
			expect(malformed.result.text).toContain('Write `?` for docs');
		} finally {
			setLenientArgValidation(undefined);
		}
		const restored = await dispatchXdevTool(makeState(), 'memory_search', '{}');
		expect(restored.result.isError).toBe(true);
	});
});

describe('只读提示采集（setReadOnlyHintResolver）', () => {
	afterEach(() => {
		setReadOnlyHintResolver(undefined);
	});

	it('派发元数据携带 readOnlyHint；未声明的设备缺省', async () => {
		setReadOnlyHintResolver((toolName) => (toolName === 'memory_search' ? true : undefined));
		const readOnly = await dispatchXdevTool(makeState(), 'memory_search', JSON.stringify({ filename: 'a' }));
		expect(readOnly.xdev.readOnlyHint).toBe(true);
		const unspecified = await dispatchXdevTool(makeState(), 'file_scan', JSON.stringify({ filename: 'a' }));
		expect(unspecified.xdev.readOnlyHint).toBeUndefined();
	});

	it('未注入解析缝时字段缺省（不臆造只读声明）', async () => {
		const result = await dispatchXdevTool(makeState(), 'memory_search', JSON.stringify({ filename: 'a' }));
		expect(result.xdev.readOnlyHint).toBeUndefined();
	});
});
