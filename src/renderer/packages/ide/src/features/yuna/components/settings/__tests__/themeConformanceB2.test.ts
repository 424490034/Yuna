/**
 * themeConformanceB2.test — 设置页 B2 组主题合规守卫。
 *
 * 覆盖范围：编码 CLI 子域（codeCli/**）与语言服务器面板。
 * 约束：源码不得出现硬编码颜色（#hex / rgb / rgba）；
 * 不得承载未登记的静态内联视觉（仅允许拖拽库注入的动态值）。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

/** 设置页目录 */
const SETTINGS_DIR = 'src/renderer/packages/ide/src/features/yuna/components/settings';

/** 需要递归扫描的子目录 */
const SCAN_DIRS = ['codeCli'];

/** 需要扫描的顶层 B2 组文件 */
const SCAN_FILES = [
	'SettingsLanguageServersPanel.tsx',
	'SettingsLanguageServersPanel.styles.ts',
	'languageServersTypes.ts',
];

/** 硬编码颜色匹配（十六进制 / rgb / rgba） */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

/** 静态内联样式匹配（对象字面量写法） */
const STATIC_INLINE_PATTERN = /style=\{\{/g;

/** 允许内联样式的文件与理由（仅动态值） */
const INLINE_STYLE_WHITELIST: Record<string, string> = {
	'ReorderableList.tsx': '拖拽库运行时计算的 transform/transition 动态值，无法由静态类承载',
};

/** 递归收集目录下的脚本文件 */
function collectScripts(dir: string): string[] {
	// info 结果文件列表
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		// info 当前条目完整路径
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			out.push(...collectScripts(full));
		} else if (['.ts', '.tsx'].includes(extname(full))) {
			out.push(full);
		}
	}
	return out;
}

/** B2 组待扫描文件（相对仓库根） */
const TARGET_FILES = [
	...SCAN_DIRS.flatMap((name) => collectScripts(join(SETTINGS_DIR, name))),
	...SCAN_FILES.map((name) => join(SETTINGS_DIR, name)),
];

/** 判断文件是否允许出现内联样式 */
function inlineStyleReason(file: string): string | undefined {
	return INLINE_STYLE_WHITELIST[file.replace(/\\/g, '/').split('/').pop() ?? ''];
}

describe('设置页 B2 组主题合规', () => {
	it('源码不含硬编码颜色（颜色必须走 var(--void-*) 令牌）', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			// info 文件源码
			const src = readFileSync(file, 'utf8');
			for (const match of src.matchAll(RAW_COLOR_PATTERN)) {
				problems.push(`${file}: 硬编码颜色 ${match[0]}`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('静态内联样式已收敛为样式组件或主题类（白名单只保留动态值）', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			// info 文件源码
			const src = readFileSync(file, 'utf8');
			// info 静态内联样式出现次数
			const count = [...src.matchAll(STATIC_INLINE_PATTERN)].length;
			if (count === 0) {
				continue;
			}
			// info 白名单理由
			const reason = inlineStyleReason(file);
			problems.push(
				reason
					? `${file}: 出现 ${count} 处内联样式，登记理由：${reason}`
					: `${file}: 出现 ${count} 处内联样式，未登记白名单`,
			);
		}
		expect(problems).toEqual([]);
	});

	it('codeCliTheme 只在 codeCli 子域内部使用', () => {
		// info 违规明细
		const problems: string[] = [];
		// info 设置页顶层脚本文件
		const topFiles = readdirSync(SETTINGS_DIR)
			.filter((name) => ['.ts', '.tsx'].includes(extname(name)))
			.map((name) => join(SETTINGS_DIR, name));
		for (const file of topFiles) {
			// info 文件源码
			const src = readFileSync(file, 'utf8');
			if (src.includes('codeCliTheme')) {
				problems.push(`${file}: 引用了 codeCli 私有主题`);
			}
		}
		expect(problems).toEqual([]);
	});
});
