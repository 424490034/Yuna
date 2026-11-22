/**
 * gptsovitsThemeGuard.test — GPT-SoVITS 设置区主题守卫
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 需要检查的源码文件 */
const TASK_FILES = [
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsConfigSection.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsEngineCard.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsOptionalConfig.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsQuickCard.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsTrainCard.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsTrainProgress.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsVoiceListCard.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/GptSovitsVoiceSetupCard.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/useGptSovits.ts',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/useGptSovitsTraining.ts',
  'src/renderer/packages/ide/src/features/yuna/components/settings/tools/gptsovits/useGptSovitsRecording.ts',
  'src/renderer/packages/ide/src/features/yuna/components/settings/general/PetVoiceAnnounceSwitches.tsx',
  'src/renderer/packages/ide/src/features/yuna/components/settings/general/GeneralVoiceTtsEngineFields.tsx',
];

/** 硬编码颜色匹配 */
const RAW_COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/g;

describe('GPT-SoVITS 设置区主题守卫', () => {
  it('源码不含硬编码颜色、私有主题与未登记内联样式', () => {
    const problems: string[] = [];
    for (const file of TASK_FILES) {
      const source = readFileSync(join(process.cwd(), file), 'utf8');
      for (const match of source.matchAll(RAW_COLOR_PATTERN)) {
        problems.push(`${file}: 硬编码颜色 ${match[0]}`);
      }
      if (source.includes('codeCliTheme')) {
        problems.push(`${file}: 引用了 codeCli 私有主题`);
      }
      if (source.includes('style={{')) {
        problems.push(`${file}: 存在未登记内联样式`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('新增样式分区只使用 --void-* 令牌', () => {
    const css = readFileSync(
      join(
        process.cwd(),
        'src/renderer/packages/ide/src/features/yuna/styles/index.css',
      ),
      'utf8',
    );
    const start = css.indexOf('.ref-gptsovits-section {');
    expect(start).toBeGreaterThanOrEqual(0);
    const nextSection = css.indexOf('\n/* ', start + 1);
    const partition = nextSection > start ? css.slice(start, nextSection) : css.slice(start);
    expect(partition).not.toMatch(RAW_COLOR_PATTERN);
  });
});
