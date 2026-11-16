/**
 * @jest-environment node
 */
// info V2 接线契约：Bedrock Provider 的语言模型入口与直接调用入口都附加断流守卫，
// info 守卫行为由 bedrockStreamGuardCore 单测覆盖（Provider 实例需要真实 AWS 凭据，接线走源码契约断言）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Bedrock Extension 源码（接线契约断言数据源） */
const bedrockSource = readFileSync(
  join(__dirname, '..', 'extensions', 'bedrock.ts'),
  'utf8',
);

describe('V2 Bedrock 断流守卫接线', () => {
  it('导入断流守卫并使用守卫包装的创建函数', () => {
    expect(bedrockSource).toContain('withBedrockStreamGuard');
    expect(bedrockSource).toContain('create: createGuardedBedrock');
  });

  it('languageModel 入口返回带守卫的模型', () => {
    expect(bedrockSource).toContain('withBedrockStreamGuard(target.languageModel(modelId))');
  });

  it('直接以模型 id 调用时同样返回带守卫的模型', () => {
    expect(bedrockSource).toContain('withBedrockStreamGuard(target(modelId))');
  });

  it('其余模型入口保持原实现透传', () => {
    expect(bedrockSource).toContain('value.bind(target)');
  });
});
