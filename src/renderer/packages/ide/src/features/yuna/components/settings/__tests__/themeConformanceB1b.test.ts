/**
 * themeConformanceB1b.test — 设置页 B1b 组主题合规守卫。
 *
 * 约束：B1b 组组件源码不得硬编码颜色（#hex / rgb / rgba）；
 * 静态内联视觉必须收敛为 ref-settings-b1b-* 共享类；
 * 仅允许登记在案的动态内联样式；不得引用 codeCli 私有主题；
 * 源码引用的 CSS 变量必须使用 --void-* 令牌且已在 yuna 样式中定义。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/** yuna 功能目录 */
const FEATURE_ROOT = 'src/renderer/packages/ide/src/features/yuna';
/** 设置页组件目录 */
const SETTINGS_DIR = join(FEATURE_ROOT, 'components/settings');
/** yuna 样式目录 */
const STYLE_DIR = join(FEATURE_ROOT, 'styles');

/** B1b 组待扫描源文件（相对设置页目录） */
const B1B_FILES = [
	'SettingsSearchPanel.tsx',
	'SettingsBrowserPanel.tsx',
	'SettingsBrowserFingerprintEditor.tsx',
	'SettingsIndexingPanel.tsx',
	'SettingsDiagnosticsPanel.tsx',
	'SettingsUsageStatsPanel.tsx',
	'SettingsAutoUpdatePanel.tsx',
	'SettingsStableKnowledgeCard.tsx',
	'SettingsCompactionThresholdsCard.tsx',
	'SettingsCompactionThresholdsCard.styles.ts',
	'SettingsCompactionThresholdsCard.model.ts',
	'SettingsCostGateCard.tsx',
	'SettingsRestrictedFoldersCard.tsx',
	'SettingsBlobExternalizationCard.tsx',
	'SettingsGitAutofetchCard.tsx',
	'SettingsPreferencesSection.tsx',
	'SettingsAppearancePanel.tsx',
	'SettingsPanelSkeleton.tsx',
	'settingsTabBar.styles.ts',
	'settingsTabGroup.tsx',
	'CapabilityOptionCard.tsx',
	'OpenClawProviderForm.tsx',
	'openclawModelBridge.ts',
].map((name) => join(SETTINGS_DIR, name));

/** 同批次一起纳入守卫的外围文件（存在才扫描） */
const EXTRA_FILES = [join(FEATURE_ROOT, 'components/shell/SettingsErrorBoundary.tsx')];

/** 允许内联样式的文件、理由与动态标记（标记缺失即视为静态视觉） */
const INLINE_STYLE_WHITELIST: Record<string, { reason: string; markers: string[] }> = {
	'SettingsUsageStatsPanel.tsx': {
		reason: '热力图列数取自统计周数、图例色块底色取自图表数据点颜色',
		markers: ['colCount', 'p.color'],
	},
	'SettingsAutoUpdatePanel.tsx': {
		reason: '下载进度条宽度取自运行时下载百分比',
		markers: ['updateStatus.progress.percent'],
	},
	'SettingsAppearancePanel.tsx': {
		reason: '主题预设浮层定位与宽度取自锚点元素实测坐标',
		markers: ['pos.'],
	},
};

/** 硬编码颜色匹配（十六进制 / rgb / rgba） */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

/** 源码内联样式块匹配 */
const INLINE_STYLE_PATTERN = /style=\{\{([\s\S]*?)\}\}/g;

/** 源码调用的 CSS 变量匹配 */
const CSS_VAR_PATTERN = /var\((--[a-z0-9-]+)/g;

/** 源码使用的 B1b 新增类名 */
const B1B_CLASS_PATTERN = /ref-settings-b1b-[a-z0-9-]+/g;

/** 待扫描文件（过滤不存在的可选文件） */
const TARGET_FILES = [...B1B_FILES, ...EXTRA_FILES].filter((file) => existsSync(file));

/** 读取文件文本 */
function readText(file: string): string {
	return readFileSync(file, 'utf8');
}

/** 文件短名（白名单键） */
function baseName(file: string): string {
	return file.replace(/\\/g, '/').split('/').pop() ?? '';
}

/** yuna 全部样式文本（用于校验变量与类名是否已定义） */
const ALL_CSS = readdirSync(STYLE_DIR)
	.filter((name) => extname(name) === '.css')
	.map((name) => readText(join(STYLE_DIR, name)))
	.join('\n');

/** 收集 B1b 源文件文本 */
const SOURCES = TARGET_FILES.map((file) => ({ file, text: readText(file) }));

describe('设置页 B1b 组主题合规', () => {
	it('源码不含硬编码颜色（颜色必须走 var(--void-*) 令牌）', () => {
		const problems: string[] = [];
		for (const { file, text } of SOURCES) {
			for (const match of text.matchAll(RAW_COLOR_PATTERN)) {
				problems.push(`${file}: 硬编码颜色 ${match[0]}`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('内联样式只保留已登记的动态值，静态视觉一律收敛为类', () => {
		const problems: string[] = [];
		for (const { file, text } of SOURCES) {
			const blocks = [...text.matchAll(INLINE_STYLE_PATTERN)];
			if (blocks.length === 0) {
				continue;
			}
			const entry = INLINE_STYLE_WHITELIST[baseName(file)];
			if (!entry) {
				problems.push(`${file}: 出现 ${blocks.length} 处内联样式，未登记白名单`);
				continue;
			}
			for (const block of blocks) {
				const body = block[1];
				const dynamic = entry.markers.some((marker) => body.includes(marker));
				if (!dynamic) {
					problems.push(`${file}: 白名单外的静态内联样式 ${block[0].slice(0, 60)}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('不通过第三方样式 prop 注入静态视觉（wrapperStyle 等）', () => {
		const problems: string[] = [];
		for (const { file, text } of SOURCES) {
			for (const match of text.matchAll(/\b[A-Za-z]*[Ss]tyle=\{\{/g)) {
				if (!match[0].startsWith('style=')) {
					problems.push(`${file}: 第三方样式 prop ${match[0]}`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('设置页 B1b 组件不引用 codeCli 私有主题', () => {
		const problems: string[] = [];
		for (const { file, text } of SOURCES) {
			if (text.includes('codeCliTheme')) {
				problems.push(`${file}: 引用了 codeCli 私有主题`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('源码引用的 CSS 变量均为 --void-* 且已在样式中定义', () => {
		const problems: string[] = [];
		for (const { file, text } of SOURCES) {
			for (const match of text.matchAll(CSS_VAR_PATTERN)) {
				const name = match[1];
				if (!name.startsWith('--void-')) {
					problems.push(`${file}: 非 --void-* 变量 ${name}`);
					continue;
				}
				if (!new RegExp(`${name}\\s*:`).test(ALL_CSS)) {
					problems.push(`${file}: 变量 ${name} 未在样式中定义`);
				}
			}
		}
		expect(problems).toEqual([]);
	});

	it('新增 ref-settings-b1b-* 类名均有样式定义', () => {
		const used = new Set<string>();
		for (const { text } of SOURCES) {
			for (const match of text.matchAll(B1B_CLASS_PATTERN)) {
				used.add(match[0]);
			}
		}
		const problems = [...used].filter(
			(name) => !new RegExp(`\\.${name}(?![A-Za-z0-9_-])`).test(ALL_CSS),
		);
		expect(problems).toEqual([]);
	});
});
