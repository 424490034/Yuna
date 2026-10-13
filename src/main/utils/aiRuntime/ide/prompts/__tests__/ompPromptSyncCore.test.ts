/**
 * ompPromptSyncCore 测试：omp catalog 条目 → 提示词目录动态条目转换。
 * 覆盖正常转换、缺失条目跳过、空 description 跳过、key 映射正确性。
 */

import { buildOmpPromptDefs, OMP_PROMPT_SYNC_TOOLS, OMP_PROMPT_SYNC_VERSION } from '../ompPromptSyncCore';

describe('buildOmpPromptDefs', () => {
	it('六件套全量转换：key/title/category/version/defaultText 正确', () => {
		const entries = Object.fromEntries(
			OMP_PROMPT_SYNC_TOOLS.map((m) => [m.tool, { name: m.tool, description: `desc-${m.tool}` }]),
		);
		const defs = buildOmpPromptDefs(entries);
		expect(defs).toHaveLength(OMP_PROMPT_SYNC_TOOLS.length);
		for (const def of defs) {
			expect(def.category).toBe('tool');
			expect(def.version).toBe(OMP_PROMPT_SYNC_VERSION);
			expect(def.readonly).toBe(false);
			// info key↔tool 映射按同步清单查找（ast_grep 的 key 后缀无法由小写化还原 tool 名）
			const mapping = OMP_PROMPT_SYNC_TOOLS.find((m) => m.key === def.key);
			expect(mapping).toBeDefined();
			expect(def.defaultText).toBe(`desc-${mapping?.tool}`);
		}
		expect(defs.map((d) => d.key)).toEqual(OMP_PROMPT_SYNC_TOOLS.map((m) => m.key));
	});

	it('缺失条目跳过（返回列表短于映射表）', () => {
		const defs = buildOmpPromptDefs({
			read: { name: 'read', description: 'desc-read' },
		});
		expect(defs).toHaveLength(1);
		expect(defs[0]?.key).toBe('tool.ompRead');
	});

	it('description 为空或非字符串的条目跳过', () => {
		const defs = buildOmpPromptDefs({
			read: { name: 'read', description: '   ' },
			write: { name: 'write', description: '' },
			edit: { name: 'edit', description: 'desc-edit' },
		});
		expect(defs).toHaveLength(1);
		expect(defs[0]?.key).toBe('tool.ompEdit');
	});
});
