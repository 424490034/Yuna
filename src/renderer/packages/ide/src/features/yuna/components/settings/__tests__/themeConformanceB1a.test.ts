/**
 * themeConformanceB1a.test — 设置页 B1a 组主题合规守卫。
 * 约束：本组组件源码不得出现硬编码颜色（#hex / rgb / rgba），
 * 静态内联视觉必须收敛到 index.css 的 ref-settings-b1a-* 共享类，
 * 且非 codeCli 组件不得直接引用 codeCliTheme 私有主题。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/** 设置页目录 */
const SETTINGS_DIR = 'src/renderer/packages/ide/src/features/yuna/components/settings';

/** 需要递归扫描的子目录 */
const SCAN_DIRS = ['ecosystem'];

/** 需要扫描的顶层 B1a 组文件 */
const SCAN_FILES = [
	'SettingsMcpPanel.tsx',
	'McpMarketView.tsx',
	'SettingsMcpJsonEditor.tsx',
	'SettingsSkillsSection.tsx',
	'SkillMarketView.tsx',
	'SkillImportDialog.tsx',
	'SettingsPluginsPanel.tsx',
	'SettingsExtensionsCard.tsx',
	'SettingsExtensionsSyncSection.tsx',
	'SettingsExtensionConfigurationCard.tsx',
	'SettingsExtensionConfigurationCard.styles.ts',
	'ExtensionConfigObjectEditor.tsx',
	'agentSettingsShared.tsx',
];

/**
 * 允许保留的内联样式登记（键为文件名，值为理由）。
 * 本组已无静态内联样式；保留空表用于拦截后续误加的静态视觉。
 */
const INLINE_STYLE_WHITELIST: Record<string, string> = {};

/** 动态值标记：仅允许令牌变量或表达式插值承载动态视觉 */
const DYNAMIC_STYLE_MARKER = /var\(--void-|--bot-accent|\$\{/;

/** 硬编码颜色匹配（十六进制 / rgb / rgba） */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

/** 递归收集目录下的脚本文件 */
function collectScripts(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			out.push(...collectScripts(full));
		} else if (['.ts', '.tsx'].includes(extname(full))) {
			out.push(full);
		}
	}
	return out;
}

/** B1a 组待扫描文件（相对仓库根） */
const TARGET_FILES = [
	...SCAN_DIRS.flatMap((name) => collectScripts(join(SETTINGS_DIR, name))),
	...SCAN_FILES.map((name) => join(SETTINGS_DIR, name)),
];

/** 判断文件是否登记了内联样式白名单 */
function inlineStyleReason(file: string): string | undefined {
	return INLINE_STYLE_WHITELIST[file.replace(/\\/g, '/').split('/').pop() ?? ''];
}

describe('设置页 B1a 组主题合规', () => {
	it('源码不含硬编码颜色（颜色必须走 var(--void-*) 令牌）', () => {
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			const src = readFileSync(file, 'utf8');
			for (const match of src.matchAll(RAW_COLOR_PATTERN)) {
				problems.push(`${file}: 硬编码颜色 ${match[0]}`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('静态内联样式已收敛到 CSS 类（白名单仅保留动态值）', () => {
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			const src = readFileSync(file, 'utf8');
			const blocks = [...src.matchAll(/style=\{\{([\s\S]*?)\}\}/g)];
			if (blocks.length === 0) {
				continue;
			}
			const reason = inlineStyleReason(file);
			if (!reason) {
				problems.push(`${file}: 出现 ${blocks.length} 处内联样式，未登记白名单`);
				continue;
			}
			for (const block of blocks) {
				if (!DYNAMIC_STYLE_MARKER.test(block[1])) {
					problems.push(`${file}: 白名单外的静态内联样式 ${block[0].slice(0, 60)}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('本组非 codeCli 组件不引用 codeCliTheme', () => {
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			const src = readFileSync(file, 'utf8');
			if (src.includes('codeCliTheme')) {
				problems.push(`${file}: 引用了 codeCli 私有主题`);
			}
		}
		expect(problems).toEqual([]);
	});
});
