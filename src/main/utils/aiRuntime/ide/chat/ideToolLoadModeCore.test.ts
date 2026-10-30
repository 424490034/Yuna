import {
	couldBecomeXdUrl,
	defaultLoadModeForToolName,
	DISCOVERABLE_TOOL_NAMES,
	ESSENTIAL_TOOL_NAMES,
	isMountableUnderXdev,
	parseXdTopicUrl,
	parseXdUrl,
	stripXdUrlPrefix,
	XDEV_KEEP_TOP_LEVEL,
	XDEV_TRANSPORT_TOOLS,
} from './ideToolLoadModeCore';

describe('工具分层核心', () => {
	it('默认档位：名单内 essential，名单外 discoverable', () => {
		expect(defaultLoadModeForToolName('read')).toBe('essential');
		expect(defaultLoadModeForToolName('grep')).toBe('essential');
		expect(defaultLoadModeForToolName('send_input')).toBe('essential');
		expect(defaultLoadModeForToolName('mcp__fs__read_file')).toBe('discoverable');
		expect(defaultLoadModeForToolName('some_extension_tool')).toBe('discoverable');
	});

	/** debug（DAP）常驻顶层：不在 essential 名单会被静默降级挂载，模型直调不可达 */
	it('debug 为 essential 常驻顶层工具', () => {
		expect(defaultLoadModeForToolName('debug')).toBe('essential');
	});

	/** IDE 扩展面（bash/think）常驻顶层：bash 审批门挂点在顶层直调路径，think 为推理面 */
	it('bash 与 think 为 essential 常驻顶层工具', () => {
		expect(defaultLoadModeForToolName('bash')).toBe('essential');
		expect(defaultLoadModeForToolName('think')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'bash' })).toBe(false);
		expect(isMountableUnderXdev({ name: 'think' })).toBe(false);
	});

	it('显式声明 loadMode 覆盖名单兜底', () => {
		expect(defaultLoadModeForToolName('read', 'discoverable')).toBe('discoverable');
		expect(defaultLoadModeForToolName('custom_tool', 'essential')).toBe('essential');
	});

	it('传输工具与豁免名单永不可挂载', () => {
		expect(isMountableUnderXdev({ name: 'read', loadMode: 'discoverable' })).toBe(false);
		expect(isMountableUnderXdev({ name: 'write', loadMode: 'discoverable' })).toBe(false);
		// info web_search 在豁免名单：即使 discoverable 也保持顶层
		expect(isMountableUnderXdev({ name: 'web_search', loadMode: 'discoverable' })).toBe(false);
		expect(XDEV_TRANSPORT_TOOLS.read).toBe(true);
		expect(XDEV_KEEP_TOP_LEVEL.grep).toBe(true);
	});

	it('discoverable 且非豁免 → 可挂载', () => {
		expect(isMountableUnderXdev({ name: 'mcp__fs__read_file' })).toBe(true);
		expect(isMountableUnderXdev({ name: 'todo_manager', loadMode: 'discoverable' })).toBe(true);
		expect(isMountableUnderXdev({ name: 'memory_read' })).toBe(false);
	});

	it('stripXdUrlPrefix 归一', () => {
		expect(stripXdUrlPrefix('xd://memory_search')).toBe('memory_search');
		expect(stripXdUrlPrefix('memory_search')).toBe('memory_search');
		expect(stripXdUrlPrefix('XD://Memory')).toBe('Memory');
	});

	it('parseXdUrl：根/设备/畸形', () => {
		expect(parseXdUrl('xd://')).toEqual({ name: null });
		expect(parseXdUrl('xd://memory_search')).toEqual({ name: 'memory_search' });
		expect(parseXdUrl('xd://a/b')).toBeNull();
		expect(parseXdUrl('https://x')).toBeNull();
	});

	it('parseXdTopicUrl：设备文档主题', () => {
		expect(parseXdTopicUrl('xd://eval/judge')).toEqual({ name: 'eval', topic: 'judge' });
		expect(parseXdTopicUrl('xd://eval')).toBeNull();
	});

	it('couldBecomeXdUrl：流式前缀判定', () => {
		expect(couldBecomeXdUrl('x')).toBe(true);
		expect(couldBecomeXdUrl('xd:/')).toBe(true);
		expect(couldBecomeXdUrl('xd://mem')).toBe(true);
		expect(couldBecomeXdUrl('wr')).toBe(false);
		expect(couldBecomeXdUrl('src/a.ts')).toBe(false);
	});
});

describe('工具档位表（分层灰度·保守子集）', () => {
	/** 表驱动：档表逐条目判 discoverable 且可挂载为设备 */
	it('档表条目判 discoverable 且可挂载', () => {
		expect(Object.keys(DISCOVERABLE_TOOL_NAMES)).toContain('ast_grep');
		for (const name of Object.keys(DISCOVERABLE_TOOL_NAMES)) {
			expect(defaultLoadModeForToolName(name)).toBe('discoverable');
			expect(isMountableUnderXdev({ name })).toBe(true);
		}
	});

	/** 档表登记即挂载口径真源：显式档表优先于 essential 名单兜底 */
	it('档表优先于 essential 名单兜底', () => {
		expect(defaultLoadModeForToolName('ast_grep')).toBe('discoverable');
		expect(defaultLoadModeForToolName('ast_grep', 'essential')).toBe('essential');
	});

	/** 暂缓外移名单保持 essential：只读会话白名单与审批档依赖收口前不挂载 */
	it('暂缓候选保持 essential 顶层', () => {
		for (const name of ['debug', 'lsp', 'lsp_diagnostics', 'memory_read']) {
			expect(defaultLoadModeForToolName(name)).toBe('essential');
			expect(isMountableUnderXdev({ name })).toBe(false);
		}
	});

	/** 豁免名单（以本仓 XDEV_KEEP_TOP_LEVEL 为准）与传输工具恒留顶层 */
	it('豁免名单与传输工具恒留顶层', () => {
		for (const name of ['grep', 'todo', 'ask', 'web_search']) {
			expect(name in XDEV_KEEP_TOP_LEVEL).toBe(true);
			expect(isMountableUnderXdev({ name, loadMode: 'discoverable' })).toBe(false);
		}
		for (const name of Object.keys(XDEV_TRANSPORT_TOOLS)) {
			expect(isMountableUnderXdev({ name, loadMode: 'discoverable' })).toBe(false);
		}
	});

	/** 档表不变量：essential/档表两名单不相交，档表不与豁免/传输名单重叠 */
	it('名单两两不相交（档表不变量）', () => {
		const allNames = [...Object.keys(ESSENTIAL_TOOL_NAMES), ...Object.keys(DISCOVERABLE_TOOL_NAMES)];
		expect(new Set(allNames).size).toBe(allNames.length);
		for (const name of Object.keys(DISCOVERABLE_TOOL_NAMES)) {
			expect(name in XDEV_KEEP_TOP_LEVEL).toBe(false);
			expect(name in XDEV_TRANSPORT_TOOLS).toBe(false);
		}
	});
});
