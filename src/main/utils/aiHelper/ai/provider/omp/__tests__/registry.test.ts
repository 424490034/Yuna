/**
 * OMP Provider 注册表单测：定义查找 / 别名归一 / 端点与环境变量解析
 */
import {
  findOmpProviderEnvApiKey,
  getOmpProviderDefinition,
  listOmpProviderDefinitions,
  resolveOmpProviderBaseUrl,
  resolveOmpProviderBaseUrlForVendor,
  resolveOmpProviderId,
} from '../registry';

describe('OMP Provider 注册表', () => {
  it('注册 Kiro / Devin / Modal / Bifrost 四个新 Provider', () => {
    const ids = listOmpProviderDefinitions().map((definition) => definition.id);
    expect(ids).toEqual(['kiro', 'devin', 'modal', 'bifrost']);
  });

  it('按别名归一到规范 id', () => {
    expect(resolveOmpProviderId('devin-cli')).toBe('devin');
    expect(resolveOmpProviderId('DEVIN-WINDSURF')).toBe('devin');
    expect(resolveOmpProviderId('unknown-provider')).toBeUndefined();
  });

  it('未注册 Provider 的端点解析返回 undefined', () => {
    expect(resolveOmpProviderBaseUrlForVendor('openai')).toBeUndefined();
  });

  it('Modal 环境变量端点自动追加 /v1 且不重复追加', () => {
    const definition = getOmpProviderDefinition('modal');
    expect(definition).toBeDefined();
    if (!definition) return;
    expect(
      resolveOmpProviderBaseUrl(definition, {
        MODAL_BASE_URL: 'https://custom.modal.direct/',
      }),
    ).toBe('https://custom.modal.direct/v1');
    expect(
      resolveOmpProviderBaseUrl(definition, {
        MODAL_BASE_URL: 'https://custom.modal.direct/v1',
      }),
    ).toBe('https://custom.modal.direct/v1');
  });

  it('Kiro 按区域环境变量解析运行时端点，非法区域回退默认', () => {
    const definition = getOmpProviderDefinition('kiro');
    expect(definition).toBeDefined();
    if (!definition) return;
    expect(
      resolveOmpProviderBaseUrl(definition, { KIRO_API_REGION: 'eu-central-1' }),
    ).toBe('https://runtime.eu-central-1.kiro.dev');
    expect(
      resolveOmpProviderBaseUrl(definition, { KIRO_API_REGION: 'bad host' }),
    ).toBeUndefined();
  });

  it('环境变量 API Key 按候选顺序命中首个非空值', () => {
    const definition = getOmpProviderDefinition('bifrost');
    expect(definition).toBeDefined();
    if (!definition) return;
    expect(
      findOmpProviderEnvApiKey(definition, { BIFROST_API_KEY: '  sk-bf-1  ' }),
    ).toEqual({ envKey: 'BIFROST_API_KEY', apiKey: 'sk-bf-1' });
    expect(findOmpProviderEnvApiKey(definition, {})).toBeUndefined();
  });
});
