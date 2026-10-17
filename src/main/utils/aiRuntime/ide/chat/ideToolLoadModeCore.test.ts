import {
	couldBecomeXdUrl,
	defaultLoadModeForToolName,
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
