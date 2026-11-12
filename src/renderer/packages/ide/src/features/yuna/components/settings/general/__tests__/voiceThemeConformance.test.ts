/**
 * 语音设置主题合规守卫：源码不得出现硬编码颜色、私有主题与未登记内联样式。
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 语音设置相关源码目录 */
const VOICE_DIR = 'src/renderer/packages/ide/src/features/yuna/components/settings/general';

/** 本次语音设置涉及的源码文件 */
const TARGET_FILES = [
	'VoiceSynthesisSection.tsx',
	'GeneralVoiceInputFields.tsx',
	'GeneralVoiceTtsEngineFields.tsx',
	'generalVoiceSection.styles.ts',
].map((name) => join(VOICE_DIR, name));

/** 硬编码颜色匹配（十六进制 / rgb / rgba） */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(/g;

/** 内联样式对象字面量匹配 */
const INLINE_STYLE_PATTERN = /style=\{\{/g;

/** 允许内联样式的文件白名单（语音设置不涉及动态视觉值） */
const INLINE_STYLE_WHITELIST: Record<string, string> = {};

/** 读取目标文件源码 */
function readTarget(file: string): string {
	return readFileSync(file, 'utf8');
}

/** 判断文件是否登记了内联样式白名单 */
function inlineStyleReason(file: string): string | undefined {
	return INLINE_STYLE_WHITELIST[file.replace(/\\/g, '/').split('/').pop() ?? ''];
}

describe('语音设置主题合规', () => {
	it('源码不含硬编码颜色（颜色必须走 var(--void-*) 令牌）', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			for (const match of readTarget(file).matchAll(RAW_COLOR_PATTERN)) {
				problems.push(`${file}: 硬编码颜色 ${match[0]}`);
			}
			RAW_COLOR_PATTERN.lastIndex = 0;
		}
		expect(problems).toEqual([]);
	});

	it('源码不引用 codeCli 私有主题', () => {
		// info 违规明细
		const problems: string[] = [];
		// info 私有主题标识拆拼：避免本测试文件自身被扫描命中
		const privateTheme = ['codeCli', 'Theme'].join('');
		for (const file of TARGET_FILES) {
			if (readTarget(file).includes(privateTheme)) {
				problems.push(`${file}: 引用了 codeCli 私有主题`);
			}
		}
		expect(problems).toEqual([]);
	});

	it('静态内联样式仅保留已登记项', () => {
		// info 违规明细
		const problems: string[] = [];
		for (const file of TARGET_FILES) {
			// info 当前文件内联样式出现次数
			const count = [...readTarget(file).matchAll(INLINE_STYLE_PATTERN)].length;
			if (count === 0) {
				continue;
			}
			if (!inlineStyleReason(file)) {
				problems.push(`${file}: 出现 ${count} 处内联样式，未登记白名单`);
			}
		}
		expect(problems).toEqual([]);
	});
});
