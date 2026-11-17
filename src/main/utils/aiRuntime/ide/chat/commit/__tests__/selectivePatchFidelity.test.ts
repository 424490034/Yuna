/**
 * CM3 补丁保真单元测试：符号链接与模式变更的 patch 渲染。
 */

import { formatTextPatch } from '../selectivePatchCore';

describe('selectivePatchCore 保真', () => {
	it('符号链接补丁保留 120000 与目标文本', () => {
		const patch = formatTextPatch('link.txt', null, { text: 'target.txt', mode: '120000' });
		expect(patch).toContain('new file mode 120000');
		expect(patch).toContain('+target.txt');
		expect(patch).toContain('\\ No newline at end of file');
	});

	it('仅模式变更时不产生内容行', () => {
		const patch = formatTextPatch(
			'tool.sh',
			{ text: 'echo hi\n', mode: '100644' },
			{ text: 'echo hi\n', mode: '100755' },
		);
		expect(patch).toContain('old mode 100644');
		expect(patch).toContain('new mode 100755');
		expect(patch).not.toContain('@@');
	});
});
