// info 启动能力解析核心测试：per-provider 能力开关与模型元数据的合并口径（多模态 / 1M 上下文）
// info 及启动副指令的 trim + 白名单校验（与面板提交、启动器同域语义）

import { resolveLaunchCapability } from '../launchCapabilityCore';
import { CLI_MAX_CONTEXT_TOKENS } from '../../../../../shared/types/codeCli';

describe('resolveLaunchCapability', () => {
  it('无开关无元数据：保留空结果且副指令为空串', () => {
    const result = resolveLaunchCapability({});
    expect(result.modelMeta).toEqual({});
    expect(result.parameters).toBe('');
  });

  it('多模态开关显式值覆盖目录值（true/false 双向覆盖）', () => {
    // info 开关 true 覆盖目录 false
    expect(
      resolveLaunchCapability({
        providerConfig: { supportsImage: true },
        modelMeta: { supportsImage: false },
      }).modelMeta.supportsImage,
    ).toBe(true);
    // info 开关 false 覆盖目录 true
    expect(
      resolveLaunchCapability({
        providerConfig: { supportsImage: false },
        modelMeta: { supportsImage: true },
      }).modelMeta.supportsImage,
    ).toBe(false);
  });

  it('多模态开关缺省：保留目录值，目录也缺省时不注入键（builders 按不支持处理）', () => {
    expect(
      resolveLaunchCapability({
        modelMeta: { supportsImage: true },
      }).modelMeta.supportsImage,
    ).toBe(true);
    expect(
      resolveLaunchCapability({
        modelMeta: { modelLabel: 'm' },
      }).modelMeta,
    ).toEqual({ modelLabel: 'm' });
  });

  it('1M 上下文开启：取目录窗口与 1M 的较大者（不缩短既有窗口）', () => {
    // info 小窗口抬升到 1M
    expect(
      resolveLaunchCapability({
        providerConfig: { maxContext: true },
        modelMeta: { contextWindow: 128000 },
      }).modelMeta.contextWindow,
    ).toBe(CLI_MAX_CONTEXT_TOKENS);
    // info 已超过 1M 的窗口保持原值
    expect(
      resolveLaunchCapability({
        providerConfig: { maxContext: true },
        modelMeta: { contextWindow: 2_000_000 },
      }).modelMeta.contextWindow,
    ).toBe(2_000_000);
    // info 无目录窗口时直接取 1M
    expect(
      resolveLaunchCapability({
        providerConfig: { maxContext: true },
      }).modelMeta.contextWindow,
    ).toBe(CLI_MAX_CONTEXT_TOKENS);
  });

  it('1M 上下文关闭或缺省：保留目录窗口原值', () => {
    expect(
      resolveLaunchCapability({
        providerConfig: { maxContext: false },
        modelMeta: { contextWindow: 128000 },
      }).modelMeta.contextWindow,
    ).toBe(128000);
    expect(
      resolveLaunchCapability({
        modelMeta: { contextWindow: 128000 },
      }).modelMeta.contextWindow,
    ).toBe(128000);
  });

  it('启动副指令 trim 后返回，空串视为未配置', () => {
    expect(
      resolveLaunchCapability({
        providerConfig: { parameters: '  --auto --verbose  ' },
      }).parameters,
    ).toBe('--auto --verbose');
    expect(
      resolveLaunchCapability({
        providerConfig: { parameters: '   ' },
      }).parameters,
    ).toBe('');
  });

  it('启动副指令含不安全字符直接抛错（与启动器同源拒绝语义）', () => {
    expect(() =>
      resolveLaunchCapability({
        providerConfig: { parameters: '--print; rm -rf /' },
      }),
    ).toThrow('启动参数包含不安全字符');
    expect(() =>
      resolveLaunchCapability({
        providerConfig: { parameters: '$(id)' },
      }),
    ).toThrow('启动参数包含不安全字符');
  });
});
