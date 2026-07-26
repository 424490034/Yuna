// info Web 搜索参数构建测试
// info 覆盖：getWebSearchParams（按 providerId/modelId 返回搜索参数）

import { getWebSearchParams } from '../websearchParams';

describe('getWebSearchParams', () => {
  // info hunyuan provider → enable_enhancement + citation
  it('should return hunyuan params', () => {
    const params = getWebSearchParams({ providerId: 'hunyuan', modelId: 'hunyuan-pro' });
    expect(params).toEqual({
      enable_enhancement: true,
      citation: true,
      search_info: true,
    });
  });

  // info dashscope provider → enable_search
  it('should return dashscope params', () => {
    const params = getWebSearchParams({ providerId: 'dashscope', modelId: 'qwen-max' });
    expect(params).toEqual({
      enable_search: true,
      search_options: { forced_search: true },
    });
  });

  // info poe provider → extra_body.web_search
  it('should return poe params', () => {
    const params = getWebSearchParams({ providerId: 'poe', modelId: 'gpt-4' });
    expect(params).toEqual({
      extra_body: { web_search: true },
    });
  });

  // info OpenAI gpt-4o-search-preview → web_search_options
  it('should return web_search_options for openai search model', () => {
    const params = getWebSearchParams({
      providerId: 'openai',
      modelId: 'gpt-4o-search-preview',
    });
    expect(params).toEqual({ web_search_options: {} });
  });

  // info OpenAI gpt-4o (非搜索模型) → 空对象
  it('should return empty for regular openai model', () => {
    const params = getWebSearchParams({ providerId: 'openai', modelId: 'gpt-4o' });
    expect(params).toEqual({});
  });

  // info 未知 provider → 空对象
  it('should return empty for unknown provider', () => {
    const params = getWebSearchParams({ providerId: 'unknown', modelId: 'foo' });
    expect(params).toEqual({});
  });

  // info 缺失 providerId/modelId → 空对象
  it('should return empty when providerId missing', () => {
    expect(getWebSearchParams({ modelId: 'gpt-4' })).toEqual({});
  });

  it('should return empty when modelId missing', () => {
    expect(getWebSearchParams({ providerId: 'openai' })).toEqual({});
  });

  // info OpenAI deep research 模型（o3-deep-research）→ web_search_options
  it('should return web_search_options for openai deep research', () => {
    const params = getWebSearchParams({
      providerId: 'openai',
      modelId: 'o3-deep-research',
    });
    expect(params).toEqual({ web_search_options: {} });
  });
});
