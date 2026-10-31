import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { IdeRuleUrlHandler, setProcessRules, getProcessRules } from './ideRuleUrlCore';
import { syncProcessRules } from './ideXdevRuntimeCore';
import type { UrlRuleMeta } from './ideUrlRouterTypes';
import { parseInternalUrl } from './ideUrlParseCore';

describe('rule:// handler', () => {
	const handler = new IdeRuleUrlHandler();

	afterEach(() => {
		setProcessRules([]);
	});

	it('spec：virtual backing + selectors lines', () => {
		expect(handler.spec.backing).toBe('virtual');
		expect(handler.spec.selectors).toBe('lines');
	});

	it('端到端：装配侧新数据源（filePath/description）下 locate/complete/resolve 真实工作', async () => {
		const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-rule-e2e-'));
		try {
			// info 模拟生产装配序列（ideChatService）：磁盘规则带 filePath/description + 设置域规则
			const ruleFile = path.join(workspace, '.yuna', 'rules', 'naming.mdc');
			await fs.mkdir(path.dirname(ruleFile), { recursive: true });
			await fs.writeFile(ruleFile, '---\nname: naming\n---\n# 命名规则原文\n', 'utf8');
			const urlRuleMetas: UrlRuleMeta[] = [
				{
					name: 'naming',
					content: '# 命名规则正文（frontmatter 已剥离）',
					filePath: ruleFile,
					description: '命名规范',
				},
				{ name: 'cfg-only', content: '# 设置域规则正文' },
			];
			// info 同步注册（生产同序：syncProcessRules 单次写入即携带 filePath/description 全字段）
			syncProcessRules(urlRuleMetas);
			expect(getProcessRules()[0]?.description).toBe('命名规范');

			// info resolve：正文 + sourcePath
			const resource = await handler.resolve(parseInternalUrl('rule://naming'));
			expect(resource.content).toBe('# 命名规则正文（frontmatter 已剥离）');
			expect(resource.sourcePath).toBe(ruleFile);

			// info locate：真实存在的源文件返回路径；不存在的返回 null
			expect(await handler.locate(parseInternalUrl('rule://naming'))).toBe(ruleFile);
			setProcessRules([{ name: 'ghost', content: 'x', filePath: path.join(workspace, 'ghost.mdc') }]);
			expect(await handler.locate(parseInternalUrl('rule://ghost'))).toBeNull();

			// info complete：带描述候选
			setProcessRules(urlRuleMetas);
			const candidates = await handler.complete(undefined);
			expect(candidates).toEqual(
				expect.arrayContaining([
					{ value: 'naming', description: '命名规范' },
					{ value: 'cfg-only' },
				]),
			);
		} finally {
			await fs.rm(workspace, { recursive: true, force: true });
		}
	});

	it('未知规则列可用清单；裸 rule:// 报错要求规则名', async () => {
		setProcessRules([{ name: 'naming', content: 'x' }]);
		await expect(handler.resolve(parseInternalUrl('rule://nope'))).rejects.toThrow(/Unknown rule: nope[\s\S]*naming/);
		await expect(handler.resolve(parseInternalUrl('rule://'))).rejects.toThrow(/requires a rule name/);
	});

	it('promptDoc：规则数为 0 不广告；有规则广告', async () => {
		const host = { skillUriAccess: true, ruleCount: 0, securityEnabled: false, settingsApproval: false };
		expect(handler.promptDoc(host)).toBeUndefined();
		expect(handler.promptDoc({ ...host, ruleCount: 1 })).toContain('rule://<name>');
	});
});
