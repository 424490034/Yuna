/**
 * 编码族表与计量路由单测
 *
 * 覆盖：族判定、五级路由目标、降级链、未知族降级到校准层。
 */
import {
  listTokenizerRoutes,
  resolveClaudeTableId,
  resolveFamily,
  resolveTokenizerRoute,
} from '../tokenizerCatalog';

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

  it('MiniMax M1–M3.x 识别为 minimax（前缀、路径前缀与厂商均覆盖）', () => {
    expect(resolveFamily('minimax-m1')).toBe('minimax');
    expect(resolveFamily('MiniMax-M2.7')).toBe('minimax');
    expect(resolveFamily('minimax-m3.1-flash')).toBe('minimax');
    expect(resolveFamily('minimaxai/minimax-m3')).toBe('minimax');
    expect(resolveFamily('some-model', 'minimax-portal-cn')).toBe('minimax');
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

  it('国产四族走本地精确并以近似层兜底（kimi 走字节域 BPE 后端）', () => {
    for (const modelId of ['qwen3-32b', 'deepseek-v4', 'glm-5.3']) {
      const route = resolveTokenizerRoute(modelId);
      expect(route.level).toBe('local-hf-exact');
      expect(route.backendId).toBe('hf-tokenizers');
      expect(route.fallbackLevels).toEqual(['local-approx', 'calibrated']);
    }
    const kimiRoute = resolveTokenizerRoute('kimi-k2');
    expect(kimiRoute.level).toBe('local-hf-exact');
    expect(kimiRoute.backendId).toBe('kimi-byte-bpe');
    expect(kimiRoute.fallbackLevels).toEqual(['local-approx', 'calibrated']);
  });

  it('Claude 族走官方端点并以近似层兜底', () => {
    const route = resolveTokenizerRoute('claude-opus-4-6');
    expect(route.level).toBe('official-api');
    expect(route.requiresNetwork).toBe(true);
    expect(route.fallbackLevels).toEqual(['local-approx', 'calibrated']);
  });

  it('MiniMax 族走本地精确原生词表，不回退 OpenAI', () => {
    const route = resolveTokenizerRoute('minimax-m3');
    expect(route.family).toBe('minimax');
    expect(route.level).toBe('local-exact');
    expect(route.backendId).toBe('native-minimax');
    expect(route.requiresNetwork).toBe(false);
    expect(route.tableId).toBeUndefined();
    expect(route.fallbackLevels).toEqual(['local-approx', 'calibrated']);
  });

  it('Claude 族路由按版本声明表 id（claude-3 与 claude-4 区分）', () => {
    expect(resolveTokenizerRoute('claude-3-5-sonnet').tableId).toBe('anthropic-claude3');
    expect(resolveTokenizerRoute('claude-3-7-haiku').tableId).toBe('anthropic-claude3');
    expect(resolveTokenizerRoute('claude-opus-4-6').tableId).toBe('anthropic-claude4');
    expect(resolveTokenizerRoute('claude-sonnet-4-5').tableId).toBe('anthropic-claude4');
    expect(resolveTokenizerRoute('claude-haiku-4-5').tableId).toBe('anthropic-claude4');
  });

  it('Claude 未知版本回落 claude3 基线表 id', () => {
    expect(resolveTokenizerRoute('claude-2.0').tableId).toBe('anthropic-claude3');
    expect(resolveTokenizerRoute('claude-future-9').tableId).toBe('anthropic-claude3');
  });

  it('国产族路由声明族级表 id，OpenAI 与未知族不声明', () => {
    expect(resolveTokenizerRoute('qwen3-32b').tableId).toBe('qwen');
    expect(resolveTokenizerRoute('deepseek-v4').tableId).toBe('deepseek');
    expect(resolveTokenizerRoute('kimi-k2').tableId).toBe('kimi');
    expect(resolveTokenizerRoute('glm-5.3').tableId).toBe('glm');
    expect(resolveTokenizerRoute('gpt-4o').tableId).toBeUndefined();
    expect(resolveTokenizerRoute('mystery-model-1').tableId).toBeUndefined();
  });

  it('版本级表 id 解析与路由声明一致', () => {
    expect(resolveClaudeTableId('claude-3-5-sonnet-20241022')).toBe('anthropic-claude3');
    expect(resolveClaudeTableId('claude-opus-4-6')).toBe('anthropic-claude4');
    expect(resolveClaudeTableId('non-claude-model')).toBe('anthropic-claude3');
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
      ['anthropic', 'deepseek', 'glm', 'kimi', 'minimax', 'openai', 'qwen', 'unknown'].sort(),
    );
  });
});
