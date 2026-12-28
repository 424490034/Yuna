/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 截取一段源码 */
function between(start: string, end: string): string {
	const startIdx = source.indexOf(start);
	expect(startIdx).toBeGreaterThanOrEqual(0);
	const endIdx = source.indexOf(end, startIdx);
	expect(endIdx).toBeGreaterThan(startIdx);
	return source.slice(startIdx, endIdx);
}

describe('官方 DSH 工具与 IDE 执行安全设置接线', () => {
	it('官方工具执行前先走统一门，按需弹 IDE 审批卡', () => {
		const block = between('// info IDE 安全设置统一门', '// info 会话作用域经 ALS');
		expect(block).toContain('resolveToolGateDecision(interaction, officialTool.name, gateArgs)');
		expect(block).toContain("gate.action === 'reject'");
		expect(block).toContain("gate.action === 'ask'");
		expect(block).toContain('waitToolApproval(');
		expect(block).toContain('canonicalPolicyToolName(officialTool.name)');
	});
});
