/**
 * themeConformance.test — 设置页 A 组主题合规守卫。
 *
 * 约束：A 组组件源码不得出现硬编码颜色（#hex / rgb / rgba），
 * 不得承载静态内联视觉；仅允许动态品牌强调色通过 --bot-accent 内联注入。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/** 设置页目录（A 组部分组件已迁入 agent-chat 包，两处都要扫描） */
const SETTINGS_DIRS = [
	'src/renderer/packages/agent-chat/src/components/settings',
	'src/renderer/packages/ide/src/features/yuna/components/settings',
];

/** 需要递归扫描的子目录 */
const SCAN_DIRS = ['general', 'models'];

/** 需要扫描的顶层 A 组文件 */
const SCAN_FILES = [
	'SettingsAgentPanel.tsx',
	'SettingsAgentBehaviorPanel.tsx',
	'SettingsRoleModelsPanel.tsx',
	'SettingsPromptPanel.tsx',
	'SettingsPromptPanelContainer.tsx',
	'SettingsTeamPanel.tsx',
	'SettingsCapabilityPanel.tsx',
	'SettingsBotsPanel.tsx',
];

/** 允许内联样式的文件与理由（仅动态值） */
const INLINE_STYLE_WHITELIST: Record<string, string> = {
	'SettingsBotsPanel.tsx': '平台品牌强调色按当前平台动态注入 --bot-accent，视觉令牌来自 --void-* 变量',
};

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

/** A 组待扫描文件（相对仓库根） */
const TARGET_FILES = [
	...SETTINGS_DIRS.flatMap((dir) =>
		SCAN_DIRS.map((name) => join(dir, name))
			.filter((path) => existsSync(path))
			.flatMap((path) => collectScripts(path)),
	),
	...SETTINGS_DIRS.flatMap((dir) =>
		SCAN_FILES.map((name) => join(dir, name)).filter((path) => existsSync(path)),
	),
];

/** 判断文件是否允许出现内联样式 */
function inlineStyleReason(file: string): string | undefined {
	return INLINE_STYLE_WHITELIST[file.replace(/\\/g, '/').split('/').pop() ?? ''];
}

describe('设置页 A 组主题合规', () => {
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

	it('静态内联样式已收敛为 CSS 类（白名单只保留动态值）', () => {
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
			// info 白名单文件只允许动态品牌强调色注入，静态视觉字段一律视为违规
			for (const block of blocks) {
				if (!block[1].includes('--bot-accent')) {
					problems.push(`${file}: 白名单外的内联样式 ${block[0].slice(0, 60)}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('设置页非 codeCli 组件不引用 codeCliTheme', () => {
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
