/**
 * @jest-environment node
 */
// info 覆盖 OpenAI Chat Completions 工具转换：strict 字段透传语义

import type { ExtendedChatCompletionCreateParams } from '../OpenAiMessageConverter'
import { OpenAiMessageConverter } from '../OpenAiMessageConverter'

/**
 * 构造仅含单个函数工具的最小请求
 *
 * @param strict 结构化输出开关；undefined 表示调用方未声明
 */
function buildParams(strict?: boolean): ExtendedChatCompletionCreateParams {
  return {
    model: 'test-model',
    messages: [{ role: 'user', content: 'find the config file' }],
    tools: [
      {
        type: 'function',
        function: {
          name: 'search_files',
          parameters: {
            type: 'object',
            properties: { query: { type: 'string' }, path: { type: 'string' } },
            required: ['query']
          },
          ...(strict === undefined ? {} : { strict })
        }
      }
    ]
  }
}

describe('OpenAiMessageConverter.toAiSdkTools strict', () => {
  // info 转换器实例在用例间复用
  const converter = new OpenAiMessageConverter()

  it('strict 为 true 时透传到下游工具定义', () => {
    // info 显式开启结构化输出应保留
    const tools = converter.toAiSdkTools(buildParams(true))
    expect(tools?.search_files).toHaveProperty('strict', true)
  })

  it('strict 为 false 时保留下游显式关闭', () => {
    // info 显式关闭同样必须保留，避免下游回退到自身默认值
    const tools = converter.toAiSdkTools(buildParams(false))
    expect(tools?.search_files).toHaveProperty('strict', false)
  })

  it('strict 缺省时下游工具定义不产生该键', () => {
    // info 未声明时不注入默认值
    const tools = converter.toAiSdkTools(buildParams())
    expect(tools?.search_files).not.toHaveProperty('strict')
  })
})
