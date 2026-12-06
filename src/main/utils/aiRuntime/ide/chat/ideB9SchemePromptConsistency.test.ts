/**
 * 6 个 B9 scheme 的 md 正文 ↔ handler fallback 常量一致性：
 * 扫描仓库 urlscheme 目录后，各 handler 在门开启时的 promptDoc 输出
 * 必须与对应 md 的 defaultText 逐字一致（promptDoc 模块常量在无目录加载期
 * 取 fallback；有目录时取 md —— 两者任一路径与 md 一致即保证同步）。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { getBuiltinPrompt, scanBuiltinPromptCatalogFromDir } from '../prompts/builtinPromptCatalog';
import { IdeSecurityUrlHandler } from './ideSecurityUrlCore';
import { IdeIssueUrlHandler, IdePrUrlHandler, type ForgeCli } from './ideIssuePrUrlCore';
import { IdeMrUrlHandler } from './ideMrUrlCore';
import { IdeVaultUrlHandler, resetVaultStateForTests, setObsidianBinaryForTests } from './ideVaultUrlCore';
import { IdeOutUrlHandler } from './ideOutUrlCore';
import { getIdeYunaSettingsStore } from './ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import type { SchemeHost } from './ideUrlRouterTypes';

/** 仓库内真实资源根（测试运行时定位 repo/resources/builtin-prompts） */
function repoPromptsRoot(): string {
	let dir = __dirname;
	for (let i = 0; i < 8; i += 1) {
		const candidate = path.join(dir, 'resources', 'builtin-prompts');
		if (fs.existsSync(candidate)) return candidate;
		dir = path.dirname(dir);
	}
	throw new Error('builtin-prompts 资源根未定位到');
}

/** 恒可用 CLI 替身（promptDoc 门开启） */
const availableCli: ForgeCli = {
	available: () => true,
	run: async () => '',
};

describe('B9 scheme md ↔ fallback 一致性', () => {
	beforeAll(() => {
		scanBuiltinPromptCatalogFromDir(repoPromptsRoot());
	});

	afterAll(() => {
		resetVaultStateForTests();
		getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
	});

	it('security/issue/pr/mr/vault/out 六个 md 正文与 handler promptDoc 逐字一致', () => {
		const security = new IdeSecurityUrlHandler({ enabled: () => true });
		const securityHost: SchemeHost = { skillUriAccess: false, ruleCount: 0, securityEnabled: true, settingsApproval: false };
		expect(security.promptDoc(securityHost)).toBe(getBuiltinPrompt('url.security')?.defaultText);

		expect(new IdeIssueUrlHandler(availableCli).promptDoc()).toBe(getBuiltinPrompt('url.issue')?.defaultText);
		expect(new IdePrUrlHandler(availableCli).promptDoc()).toBe(getBuiltinPrompt('url.pr')?.defaultText);
		expect(new IdeMrUrlHandler(availableCli).promptDoc()).toBe(getBuiltinPrompt('url.mr')?.defaultText);

		getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
			agent: { vaultTools: true },
		});
		setObsidianBinaryForTests('obsidian');
		expect(new IdeVaultUrlHandler().promptDoc()).toBe(getBuiltinPrompt('url.vault')?.defaultText);

		const outHost: SchemeHost = { skillUriAccess: false, ruleCount: 0, securityEnabled: false, settingsApproval: false, outReplies: true };
		expect(new IdeOutUrlHandler().promptDoc(outHost)).toBe(getBuiltinPrompt('url.out')?.defaultText);
	});
});
