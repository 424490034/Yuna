/**
 * @jest-environment node
 */
// info compositionBuilder extraPlugins 合并单元测试
// info 覆盖：合法 specifier 追加、id 冲突跳过、未知 specifier fail-closed、缺省不追加
import path from 'node:path';
import { buildDshCompositionYaml } from '../compositionBuilder';
import type { DshRuntimeEntrySpecifier } from '@yuan-platform/dsh-bridge';

// info 基础输入（最小合法形状；平台固定 win32 隔离环境差异）
function baseInput() {
  return {
    providerName: 'test-provider',
    api: 'openai-completions' as const,
    baseUrl: 'https://example.invalid/v1',
    modelConfig: {
      id: 'test-model',
      contextWindow: 128000,
      maxTokens: 8192,
      input: ['text'] as Array<'text'>,
    },
    workspacePath: 'D:\\work',
    dshRoot: 'D:\\dsh-home',
    sessionsRoot: 'D:\\dsh-home\\sessions',
    permissionMode: 'default' as const,
    persona: '',
    customBase: false,
    skillDirs: [],
    platform: 'win32' as NodeJS.Platform,
  };
}

describe('buildDshCompositionYaml extraPlugins', () => {
  test('缺省 extraPlugins 不追加条目', () => {
    const yaml = buildDshCompositionYaml(baseInput());
    expect(yaml).not.toContain('id: extra-demo');
  });

  test('合法 specifier 追加为预打包产物 file URL 条目', () => {
    const yaml = buildDshCompositionYaml({
      ...baseInput(),
      extraPlugins: [{ id: 'extra-timer-b', specifier: '@deepseek-ai/cordis-plugin-timer' as DshRuntimeEntrySpecifier }],
    });
    // info 追加条目解析为预打包产物 URL（runtime/timer.mjs）
    expect(yaml).toContain('id: extra-timer-b');
    expect(yaml).toMatch(/runtime\/timer\.mjs/);
  });

  test('与基础条目 id 冲突时跳过（基础条目优先）', () => {
    const yaml = buildDshCompositionYaml({
      ...baseInput(),
      extraPlugins: [{ id: 'timer', specifier: '@deepseek-ai/cordis-plugin-timer' as DshRuntimeEntrySpecifier }],
    });
    // info 基础条目 timer 仅出现一次
    const matches = yaml.match(/- id: timer\n/g) ?? [];
    expect(matches).toHaveLength(1);
  });

  test('未知 specifier 抛错（fail-closed）', () => {
    expect(() =>
      buildDshCompositionYaml({
        ...baseInput(),
        extraPlugins: [
          { id: 'rogue', specifier: 'not-in-whitelist' as unknown as DshRuntimeEntrySpecifier },
        ],
      }),
    ).toThrow();
  });

  test('可选 config 块透传', () => {
    const yaml = buildDshCompositionYaml({
      ...baseInput(),
      extraPlugins: [
        {
          id: 'extra-with-config',
          specifier: '@deepseek-ai/cordis-plugin-timer' as DshRuntimeEntrySpecifier,
          config: { interval: 5 },
        },
      ],
    });
    expect(yaml).toContain('interval: 5');
  });
});
