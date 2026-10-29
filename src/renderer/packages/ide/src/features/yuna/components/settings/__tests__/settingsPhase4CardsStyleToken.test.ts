/**
 * settingsPhase4CardsStyleToken.test — 四期新增设置卡样式令牌守卫。
 * 防回归：四期新卡 styles 内严禁 raw font-size/font-weight 魔法数字，一律走 ide styles 设计令牌。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 设置卡组件目录 */
const SETTINGS_DIR = 'src/renderer/packages/ide/src/features/yuna/components/settings';

/** 四期新增设置卡的 styles 文件（存在才扫描，为后续新卡预留扩展位） */
const PHASE4_STYLES_FILES = [
	'SettingsCompactionThresholdsCard.styles.ts',
	'SettingsCostGateCard.styles.ts',
	'SettingsRestrictedFoldersCard.styles.ts',
	'SettingsBlobExternalizationCard.styles.ts',
	'SettingsStableKnowledgeCard.styles.ts',
].map((name) => join(SETTINGS_DIR, name));

describe('四期新增设置卡样式令牌守卫', () => {
	it('styles 内不含 raw font-size/font-weight 魔法数字', () => {
		const problems: string[] = [];
		for (const file of PHASE4_STYLES_FILES) {
			if (!existsSync(file)) {
				continue;
			}
			const src = readFileSync(file, 'utf8');
			if (/font-size:\s*\d+px/.test(src)) {
				problems.push(`${file}: 含 raw font-size 魔法数字`);
			}
			if (/font-weight:\s*\d+/.test(src)) {
				problems.push(`${file}: 含 raw font-weight 魔法数字`);
			}
		}
		expect(problems).toEqual([]);
	});
});
