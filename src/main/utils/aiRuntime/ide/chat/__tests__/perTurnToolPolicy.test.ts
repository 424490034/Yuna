/**
 * 按轮工具策略单测：
 * 仅当显式 webSearch === false 时移除联网工具，缺省与 true 均不改动工具面。
 */
import { applyPerTurnToolPolicy } from '../perTurnToolPolicy';

describe('applyPerTurnToolPolicy', () => {
	// info 覆盖两种工具命名：命名空间版与兼容版
	const tools: Record<string, unknown> = {
		web__search: { name: 'web__search' },
		web__fetch: { name: 'web__fetch' },
		web_search: { name: 'web_search' },
		web_fetch: { name: 'web_fetch' },
		read_file: { name: 'read_file' },
		memory_read: { name: 'memory_read' },
	};

	it('缺省与显式开启时保持工具面原样', () => {
		expect(applyPerTurnToolPolicy(tools)).toBe(tools);
		expect(applyPerTurnToolPolicy(tools, {})).toBe(tools);
		expect(applyPerTurnToolPolicy(tools, { webSearch: true })).toBe(tools);
	});

	it('显式关闭时移除联网工具且不改动入参', () => {
		const next = applyPerTurnToolPolicy(tools, { webSearch: false });

		expect(next).toEqual({
			read_file: { name: 'read_file' },
			memory_read: { name: 'memory_read' },
		});
		expect(tools).toHaveProperty('web__search');
		expect(tools).toHaveProperty('web__fetch');
		expect(tools).toHaveProperty('web_search');
		expect(tools).toHaveProperty('web_fetch');
	});

	it('非联网工具全部保留', () => {
		const next = applyPerTurnToolPolicy(tools, { webSearch: false });

		expect(next).toHaveProperty('read_file');
		expect(next).toHaveProperty('memory_read');
	});
});
