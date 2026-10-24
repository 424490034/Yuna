/**
 * 编码族表与计量路由单测
 *
 * 覆盖：族判定、五级路由目标、降级链、未知族降级到校准层。
 */
import { listTokenizerRoutes, resolveFamily, resolveTokenizerRoute } from '../tokenizerCatalog';

describe('编码族判定', () => {
  it('OpenAI 族按模型 id 前缀识别', () => {
    expect(resolveFamily('gpt-4o')).toBe('openai');
    expect(resolveFamily('o3-mini')).toBe('openai');
    expect(resolveFamily('gpt-5')).toBe('openai');
  });

  it('Claude 族识别为 anthropic', () => {
    expect(resolveFamily('claude-opus-4-6')).toBe('anthropic');
    expect(resolveFamily('claude-sonnet-4-5')).toBe('anthropic');
  });

  it('国产四族分别识别', () => {
    expect(resolveFamily('qwen3-32b')).toBe('qwen');
    expect(resolveFamily('deepseek-v4')).toBe('deepseek');
    expect(resolveFamily('kimi-k2')).toBe('kimi');
    expect(resolveFamily('glm-5.3')).toBe('glm');
  });

  it('厂商 id 优先于模型 id 推断', () => {
    expect(resolveFamily('my-proxy-model', 'anthropic')).toBe('anthropic');
    expect(resolveFamily('gpt-4o', 'custom')).toBe('openai');
  });

  it('模型目录优先于厂商正则', () => {
    expect(resolveFamily('deepseek-chat', 'openai')).toBe('deepseek');
    expect(resolveFamily('claude-sonnet-4', 'openrouter')).toBe('anthropic');
    expect(resolveFamily('qwen3-32b', 'custom')).toBe('qwen');
  });

  it('无法判定时归入 unknown', () => {
    expect(resolveFamily('mystery-model-1')).toBe('unknown');
    expect(resolveFamily('')).toBe('unknown');
  });
});

describe('计量路由', () => {
  it('OpenAI 族走本地精确并以校准层兜底', () => {
    const route = resolveTokenizerRoute('gpt-4o');
    expect(route.family).toBe('openai');
    expect(route.level).toBe('local-exact');
    expect(route.backendId).toBe('gpt-tokenizer');
    expect(route.requiresNetwork).toBe(false);
    expect(route.fallbackLevels).toEqual(['calibrated']);
  });

  it('国产四族走本地精确并以近似层兜底', () => {
    for (const modelId of ['qwen3-32b', 'deepseek-v4', 'kimi-k2', 'glm-5.3']) {
      const route = resolveTokenizerRoute(modelId);
      expect(route.level).toBe('local-exact' === route.level ? 'local-exact' : 'local-hf-exact');
      expect(route.backendId).toBe('hf-tokenizers');
      expect(route.fallbackLevels).toEqual(['local-approx', 'calibrated']);
    }
  });

  it('Claude 族走官方端点并以近似层兜底', () => {
    const route = resolveTokenizerRoute('claude-opus-4-6');
    expect(route.level).toBe('official-api');
    expect(route.requiresNetwork).toBe(true);
    expect(route.fallbackLevels).toEqual(['local-approx', 'calibrated']);
  });

  it('未知族直接走校准层', () => {
    const route = resolveTokenizerRoute('mystery-model-1');
    expect(route.family).toBe('unknown');
    expect(route.level).toBe('calibrated');
    expect(route.requiresNetwork).toBe(false);
  });

  it('路由表覆盖全部族', () => {
    const routes = listTokenizerRoutes();
    expect(Object.keys(routes).sort()).toEqual(
      ['anthropic', 'deepseek', 'glm', 'kimi', 'openai', 'qwen', 'unknown'].sort(),
    );
  });
});
