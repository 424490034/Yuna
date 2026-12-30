import {
	couldBecomeXdUrl,
	declareToolTiers,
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
		expect(defaultLoadModeForToolName('TaskCreate')).toBe('essential');
		expect(defaultLoadModeForToolName('wait')).toBe('essential');
		expect(defaultLoadModeForToolName('job_status')).toBe('essential');
		expect(defaultLoadModeForToolName('send_input')).toBe('discoverable');
		expect(defaultLoadModeForToolName('mcp__fs__read_file')).toBe('discoverable');
		expect(defaultLoadModeForToolName('some_extension_tool')).toBe('discoverable');
	});

	/** debug（DAP）已外移设备档：不在 essential 名单，经 xd:// 挂载可达 */
	it('debug 为 discoverable 外移工具', () => {
		expect(defaultLoadModeForToolName('debug')).toBe('discoverable');
		expect(isMountableUnderXdev({ name: 'debug' })).toBe(true);
	});

	/** IDE 扩展面（bash）常驻顶层：bash 审批门挂点在顶层直调路径 */
	it('bash 常驻顶层，think 外移设备档', () => {
		expect(defaultLoadModeForToolName('bash')).toBe('essential');
		expect(defaultLoadModeForToolName('think')).toBe('discoverable');
		expect(isMountableUnderXdev({ name: 'bash' })).toBe(false);
		expect(isMountableUnderXdev({ name: 'think' })).toBe(true);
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

	it('discoverable 且非豁免 → 可挂载；essential 且非豁免 → 不可挂载', () => {
		expect(isMountableUnderXdev({ name: 'mcp__fs__read_file' })).toBe(true);
		expect(isMountableUnderXdev({ name: 'todo_manager', loadMode: 'discoverable' })).toBe(true);
		expect(isMountableUnderXdev({ name: 'memory_read' })).toBe(true);
		expect(isMountableUnderXdev({ name: 'bash' })).toBe(false);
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

describe('工具档位表（分层灰度·检索面回迁顶层）', () => {
	/** 表驱动：档表逐条目判 discoverable 且可挂载为设备 */
	it('档表条目判 discoverable 且可挂载', () => {
		expect(Object.keys(DISCOVERABLE_TOOL_NAMES)).toContain('debug');
		for (const name of Object.keys(DISCOVERABLE_TOOL_NAMES)) {
			expect(defaultLoadModeForToolName(name)).toBe('discoverable');
			expect(isMountableUnderXdev({ name })).toBe(true);
		}
	});

	/** 档表登记即挂载口径真源：显式档表优先于 essential 名单兜底 */
	it('档表优先于 essential 名单兜底', () => {
		expect(defaultLoadModeForToolName('debug')).toBe('discoverable');
		expect(defaultLoadModeForToolName('debug', 'essential')).toBe('essential');
	});

	/** 核心检索面常驻：glob/find/grep 保留顶层；代码智能按需发现 */
	it('核心检索面锁定为 essential，代码智能外移', () => {
		for (const name of ['grep', 'find', 'glob']) {
			expect(name in ESSENTIAL_TOOL_NAMES).toBe(true);
			expect(name in DISCOVERABLE_TOOL_NAMES).toBe(false);
			expect(defaultLoadModeForToolName(name)).toBe('essential');
		}
		for (const name of ['ast_grep', 'lsp']) {
			expect(name in DISCOVERABLE_TOOL_NAMES).toBe(true);
			expect(name in ESSENTIAL_TOOL_NAMES).toBe(false);
			expect(defaultLoadModeForToolName(name)).toBe('discoverable');
			expect(isMountableUnderXdev({ name })).toBe(true);
		}
	});

	/** 长任务协调核心常驻：wait/job_status 不得被外移为设备 */
	it('wait/job_status 锁定为 essential 顶层', () => {
		for (const name of ['wait', 'job_status']) {
			expect(name in ESSENTIAL_TOOL_NAMES).toBe(true);
			expect(name in DISCOVERABLE_TOOL_NAMES).toBe(false);
			expect(defaultLoadModeForToolName(name)).toBe('essential');
			expect(isMountableUnderXdev({ name })).toBe(false);
		}
	});

	/** CUA 主入口常驻：开启后直接出现在顶层工具面，避免经 xd:// 二次发现 */
	it('cua_run_code 锁定为 essential 顶层', () => {
		expect('cua_run_code' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('cua_run_code' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('cua_run_code')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'cua_run_code' })).toBe(false);
	});

	it('原始 cua 工具也保留在 essential 顶层', () => {
		expect('cua' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('cua' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('cua')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'cua' })).toBe(false);
	});

	it('whale 增强工具也保留在 essential 顶层', () => {
		expect('whale' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('whale' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('whale')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'whale' })).toBe(false);
	});

	it('skill 加载器保留在 essential 顶层', () => {
		expect('skill' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('skill' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('skill')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'skill' })).toBe(false);
	});

	/** CUA 批量入口常驻：与 cua_run_code 同层出现，不能因设备发现门槛被隐藏 */
	it('cua_flow 锁定为 essential 顶层', () => {
		expect('cua_flow' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('cua_flow' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('cua_flow')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'cua_flow' })).toBe(false);
	});

	/** 外置浏览器最高优先：browser 常驻顶层，不再经 xd:// 设备发现降权 */
	it('browser 锁定为 essential 顶层', () => {
		expect('browser' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('browser' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('browser')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'browser' })).toBe(false);
	});

	/** 知识库统一请求入口常驻顶层：避免主动召回前被 xd:// 设备发现门槛拦住 */
	it('knowledge 锁定为 essential 顶层', () => {
		expect('knowledge' in ESSENTIAL_TOOL_NAMES).toBe(true);
		expect('knowledge' in DISCOVERABLE_TOOL_NAMES).toBe(false);
		expect(defaultLoadModeForToolName('knowledge')).toBe('essential');
		expect(isMountableUnderXdev({ name: 'knowledge' })).toBe(false);
	});

	/** 剩余外移锁定：档表登记 + essential 名单移除（漏登记即回落 essential 破坏挂载） */
	it('低频控制面锁定为 discoverable', () => {
		for (const name of [
			'debug',
			'lsp_diagnostics',
			'memory_read',
			'TaskGet',
			'send_input',
			'resume_agent',
			'close_agent',
			'service',
			'terminal',
			'think',
		]) {
			expect(name in DISCOVERABLE_TOOL_NAMES).toBe(true);
			expect(name in ESSENTIAL_TOOL_NAMES).toBe(false);
			expect(defaultLoadModeForToolName(name)).toBe('discoverable');
			expect(isMountableUnderXdev({ name })).toBe(true);
		}
	});

	/** 档位声明收口：装配侧经 declareToolTiers 挂 loadMode/approvalTier（绕开条目类型多余属性检查） */
	it('declareToolTiers 就地附加档位声明并返回同一对象', () => {
		const entry = { description: 'x', execute: async () => '' };
		const declared = declareToolTiers(entry, { loadMode: 'discoverable' });
		expect(declared).toBe(entry);
		expect(declared.loadMode).toBe('discoverable');
		expect(defaultLoadModeForToolName('custom', declared.loadMode)).toBe('discoverable');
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
