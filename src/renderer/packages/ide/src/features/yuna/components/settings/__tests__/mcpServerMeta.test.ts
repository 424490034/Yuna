/**
 * mcpServerMeta 用例：来源/范围判定与跨分区同名冲突聚合。
 */
import type { McpServerConfig, McpToolCallMetrics } from '../../../../../../../agent-chat/src/types/mcpTypes';
import {
	collectMcpConflicts,
	formatMcpLatencyMs,
	hasMcpToolCalls,
	normalizeMcpServerName,
	resolveMcpScopeKey,
	resolveMcpScopeKind,
	resolveMcpSourceKey,
	resolveMcpSourceKind,
} from '../../../../../../../agent-chat/src/components/settings/mcpServerMeta';

/** 构造最小 server 配置 */
function makeConfig(overrides: Partial<McpServerConfig> & { id: string; name: string }): McpServerConfig {
	return {
		...overrides,
		id: overrides.id,
		name: overrides.name,
		enabled: overrides.enabled ?? true,
		transport: overrides.transport ?? 'stdio',
	};
}

describe('mcpServerMeta 来源判定', () => {
	it('内置标识优先于 source 字段', () => {
		const config = makeConfig({ id: 'b1', name: 'Builtin', isBuiltin: true, source: 'manual' });
		expect(resolveMcpSourceKind(config)).toBe('builtin');
		expect(resolveMcpSourceKey('builtin')).toBe('mcp.source.builtin');
	});

	it('插件来源标识优先展示为插件', () => {
		const config = makeConfig({ id: 'p1', name: 'Plugin', pluginSourceName: 'demo-plugin' });
		expect(resolveMcpSourceKind(config)).toBe('plugin');
	});

	it('宿主 source 字段映射到展示来源', () => {
		expect(resolveMcpSourceKind(makeConfig({ id: 'w1', name: 'W', source: 'workspace' }))).toBe('workspace');
		expect(resolveMcpSourceKind(makeConfig({ id: 'm1', name: 'M', source: 'market' }))).toBe('market');
		expect(resolveMcpSourceKind(makeConfig({ id: 'i1', name: 'I', source: 'imported' }))).toBe('imported');
	});

	it('缺失 source 时回退为用户来源', () => {
		expect(resolveMcpSourceKind(makeConfig({ id: 'u1', name: 'U' }))).toBe('manual');
	});
});

describe('mcpServerMeta 范围判定', () => {
	it('插件 server 范围固定为插件', () => {
		const config = makeConfig({ id: 'p1', name: 'P', pluginSourceName: 'demo-plugin' });
		expect(resolveMcpScopeKind(config, 'inherited')).toBe('plugin');
		expect(resolveMcpScopeKey('plugin')).toBe('mcp.scope.plugin');
	});

	it('项目配置来源范围判定为项目', () => {
		const config = makeConfig({ id: 'w1', name: 'W', source: 'workspace' });
		expect(resolveMcpScopeKind(config, 'inherited')).toBe('project');
	});

	it('IDE 专属分区范围判定为 IDE', () => {
		const config = makeConfig({ id: 'ide.1', name: 'Own' });
		expect(resolveMcpScopeKind(config, 'owned')).toBe('ide');
	});

	it('宿主继承的普通 server 范围判定为用户', () => {
		const config = makeConfig({ id: 'u1', name: 'User' });
		expect(resolveMcpScopeKind(config, 'inherited')).toBe('user');
	});
});

describe('mcpServerMeta 同名冲突聚合', () => {
	it('名称大小写与空白归一后命中冲突', () => {
		const conflicts = collectMcpConflicts([
			{ section: 'owned', servers: [makeConfig({ id: 'ide.1', name: ' Demo ' })] },
			{ section: 'inherited', servers: [makeConfig({ id: 'srv-2', name: 'demo', source: 'workspace' })] },
		]);
		expect(normalizeMcpServerName(' Demo ')).toBe('demo');
		expect(conflicts.get('owned:ide.1')?.peers.map((peer) => peer.name)).toEqual(['demo']);
		expect(conflicts.get('inherited:srv-2')?.peers.map((peer) => peer.sourceKey)).toEqual([
			'mcp.source.manual',
		]);
	});

	it('跨三个分区的同名条目两两可见', () => {
		const conflicts = collectMcpConflicts([
			{ section: 'owned', servers: [makeConfig({ id: 'ide.1', name: 'dup' })] },
			{ section: 'inherited', servers: [makeConfig({ id: 'srv-2', name: 'dup' })] },
			{ section: 'plugin', servers: [makeConfig({ id: 'srv-3', name: 'DUP', pluginSourceName: 'demo' })] },
		]);
		expect(conflicts.get('owned:ide.1')?.peers).toHaveLength(2);
		expect(conflicts.get('inherited:srv-2')?.peers).toHaveLength(2);
		expect(conflicts.get('plugin:srv-3')?.peers).toHaveLength(2);
	});

	it('唯一名称不产生冲突条目', () => {
		const conflicts = collectMcpConflicts([
			{ section: 'owned', servers: [makeConfig({ id: 'ide.1', name: 'only' })] },
			{ section: 'inherited', servers: [makeConfig({ id: 'srv-2', name: 'other' })] },
		]);
		expect(conflicts.size).toBe(0);
	});
});

describe('mcpServerMeta 调用指标展示', () => {
	/** 构造带调用计数的指标 */
	function makeMetrics(overrides: Partial<McpToolCallMetrics> = {}): McpToolCallMetrics {
		return {
			successCount: 1,
			failureCount: 0,
			totalCount: 1,
			...overrides,
		};
	}

	it('延迟不足 1 秒展示整数毫秒', () => {
		expect(formatMcpLatencyMs(120)).toBe('120ms');
		expect(formatMcpLatencyMs(0)).toBe('0ms');
	});

	it('延迟达到 1 秒展示一位小数秒', () => {
		expect(formatMcpLatencyMs(1200)).toBe('1.2s');
		expect(formatMcpLatencyMs(1000)).toBe('1.0s');
	});

	it('缺失或非法延迟返回 null（UI 展示占位）', () => {
		expect(formatMcpLatencyMs(undefined)).toBeNull();
		expect(formatMcpLatencyMs(-1)).toBeNull();
		expect(formatMcpLatencyMs(Number.POSITIVE_INFINITY)).toBeNull();
	});

	it('仅有确认调用数据后才视为可展示指标', () => {
		expect(hasMcpToolCalls(undefined)).toBe(false);
		expect(hasMcpToolCalls(makeMetrics({ totalCount: 0 }))).toBe(false);
		expect(hasMcpToolCalls(makeMetrics({ failureCount: 2, totalCount: 2 }))).toBe(true);
	});
});
