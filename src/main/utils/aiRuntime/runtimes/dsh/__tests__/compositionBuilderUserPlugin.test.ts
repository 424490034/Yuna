/**
 * @jest-environment node
 */
// info 方案 C 补充：composition fileUrl 合并（用户 dsh 插件直引）
import { buildDshCompositionYaml } from '../compositionBuilder';

// info 基础输入（最小合法形状）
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

describe('buildDshCompositionYaml 用户 dsh 插件 fileUrl', () => {
  test('fileUrl 直引磁盘产物', () => {
    const yaml = buildDshCompositionYaml({
      ...baseInput(),
      extraPlugins: [
        {
          id: 'yuna-dsh-echo',
          fileUrl: 'file:///D:/plugins/demo/dist/echo.mjs',
        },
      ],
    });
    expect(yaml).toContain('id: yuna-dsh-echo');
    expect(yaml).toContain('file:///D:/plugins/demo/dist/echo.mjs');
  });

  test('specifier 与 fileUrl 均缺失时抛错', () => {
    expect(() =>
      buildDshCompositionYaml({
        ...baseInput(),
        extraPlugins: [{ id: 'broken' }],
      }),
    ).toThrow('requires specifier or fileUrl');
  });
});
