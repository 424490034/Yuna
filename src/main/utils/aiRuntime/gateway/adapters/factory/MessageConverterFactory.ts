/**
 * Message Converter Factory
 *
 * Factory for creating message converters based on input format.
 * Uses generics for type-safe converter creation.
 */

import type { MessageCreateParams } from '@anthropic-ai/sdk/resources/messages'

import { AnthropicMessageConverter, type ReasoningCache } from '../converters/AnthropicMessageConverter'
import { type GeminiGenerateContentRequest, GeminiMessageConverter } from '../converters/GeminiMessageConverter'
import { type ExtendedChatCompletionCreateParams, OpenAiMessageConverter } from '../converters/OpenAiMessageConverter'
import {
  OpenAiResponsesMessageConverter,
  type ResponsesCreateParams
} from '../converters/OpenAiResponsesMessageConverter'
import type { IMessageConverter, InputFormat } from '../interfaces'
import type { ThoughtSignatureReplayCapabilities } from '../../../compat/thoughtSignatureCompatCore'

/**
 * Type mapping from input format to parameter type
 */
export type InputParamsMap = {
  openai: ExtendedChatCompletionCreateParams
  anthropic: MessageCreateParams
  'openai-responses': ResponsesCreateParams
  gemini: GeminiGenerateContentRequest
}

/**
 * Options for creating converters
 */
export interface ConverterOptions {
  googleReasoningCache?: ReasoningCache
  openRouterReasoningCache?: ReasoningCache
  /** info 思考签名回放能力位（Gemini 输入链路使用，缺省保持原样回放） */
  capabilities?: ThoughtSignatureReplayCapabilities
}

/**
 * Message Converter Factory
 *
 * Creates message converters for different input formats with type safety.
 *
 * @example
 * ```typescript
 * const converter = MessageConverterFactory.create('anthropic', {
 *   googleReasoningCache,
 *   openRouterReasoningCache
 * })
 * // converter is typed as IMessageConverter<MessageCreateParams>
 * const messages = converter.toAiSdkMessages(params)
 * const options = converter.extractStreamOptions(params)
 * ```
 */
export class MessageConverterFactory {
  /**
   * Create a message converter for the specified input format
   *
   * @param format - The input format ('openai' | 'anthropic')
   * @param options - Optional converter options
   * @returns A typed message converter instance
   */
  static create<T extends InputFormat>(
    format: T,
    options: ConverterOptions = {}
  ): IMessageConverter<InputParamsMap[T]> {
    if (format === 'openai') {
      return new OpenAiMessageConverter({
        capabilities: options.capabilities
      }) as IMessageConverter<InputParamsMap[T]>
    }
    if (format === 'openai-responses') {
      return new OpenAiResponsesMessageConverter() as IMessageConverter<InputParamsMap[T]>
    }
    if (format === 'gemini') {
      return new GeminiMessageConverter({
        capabilities: options.capabilities
      }) as IMessageConverter<InputParamsMap[T]>
    }
    return new AnthropicMessageConverter({
      googleReasoningCache: options.googleReasoningCache,
      openRouterReasoningCache: options.openRouterReasoningCache
    }) as IMessageConverter<InputParamsMap[T]>
  }
}

export default MessageConverterFactory