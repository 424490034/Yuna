/**
 * @jest-environment node
 */
// info service tier 请求体接线测试：默认省略、族内透传与端点未声明降级

import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildResponsesBody } from '../nativeResponsesRequestBody';

/** 最小提示词 */
const prompt: LanguageModelV3Prompt = [];

/** 构造带 providerOptions 的调用参数 */
function options(providerOptions?: Record<string, Record<string, unknown>>): LanguageModelV3CallOptions {
  return { prompt, ...(providerOptions ? { providerOptions } : {}) } as LanguageModelV3CallOptions;
}

describe('buildResponsesBody service tier', () => {
  it('未设置时不写 service_tier，默认请求行为不变', () => {
    const body = buildResponsesBody('gpt-5', options(), false, 'openai');
    expect(body).not.toHaveProperty('service_tier');
  });

  it('auto 维持省略', () => {
    const body = buildResponsesBody('gpt-5', options({ openai: { serviceTier: 'auto' } }), false, 'openai');
    expect(body).not.toHaveProperty('service_tier');
  });

  it('priority 原样写入', () => {
    const body = buildResponsesBody('gpt-5', options({ openai: { serviceTier: 'priority' } }), false, 'openai');
    expect(body.service_tier).toBe('priority');
  });

  it('端点未声明 ultrafast 时降级省略', () => {
    const body = buildResponsesBody(
      'gpt-5',
      options({ openai: { serviceTier: 'ultrafast', serviceTiers: ['priority'] } }),
      false,
      'openai',
    );
    expect(body).not.toHaveProperty('service_tier');
  });

  it('端点声明 ultrafast 时写入', () => {
    const body = buildResponsesBody(
      'gpt-5',
      options({ openai: { serviceTier: 'ultrafast', serviceTiers: ['ultrafast'] } }),
      false,
      'openai',
    );
    expect(body.service_tier).toBe('ultrafast');
  });
});
