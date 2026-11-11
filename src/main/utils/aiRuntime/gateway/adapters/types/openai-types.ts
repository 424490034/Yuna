/* eslint-disable @typescript-eslint/no-namespace */
/**
 * Self-declared OpenAI API types for the adapter layer.
 * These types are based on the OpenAI API specification and are used
 * as a lightweight alternative to the full OpenAI SDK.
 */

export namespace OpenAI {
  export namespace Chat {
    export namespace Completions {
      export interface ChatCompletionChunk {
        id: string
        object: string
        created: number
        model: string
        choices: Array<{
          index: number
          delta: {
            role?: 'assistant'
            content?: string | null
            tool_calls?: Array<{
              index: number
              id: string
              type: 'function'
              function: {
                name: string
                arguments: string
              }
            }>
          }
          finish_reason: 'stop' | 'length' | 'tool_calls' | 'content_filter' | null
          logprobs?: unknown
        }>
        usage?: {
          prompt_tokens: number
          completion_tokens: number
          total_tokens: number
        }
      }

      export interface ChatCompletion {
        id: string
        object: string
        created: number
        model: string
        choices: Array<{
          index: number
          message: ChatCompletionMessage
          finish_reason: 'stop' | 'length' | 'tool_calls' | 'content_filter' | null
          logprobs: unknown
        }>
        usage?: {
          prompt_tokens: number
          completion_tokens: number
          total_tokens: number
        }
      }

      export interface ChatCompletionMessage {
        role: 'assistant'
        content: string | null
        refusal: string | null
        tool_calls?: ChatCompletionMessageToolCall[]
      }

      export interface ChatCompletionMessageToolCall {
        id: string
        type: 'function'
        function: {
          name: string
          arguments: string
        }
      }
    }
  }

  export namespace Responses {
    export interface Response {
      id: string
      object: string
      created_at: number
      status: string
      model: string
      output: ResponseOutputItem[]
      usage?: ResponseUsage
    }

    export type ResponseOutputItem = ResponseOutputMessage | ResponseFunctionToolCall

    export interface ResponseOutputMessage {
      type: 'message'
      id: string
      status: string
      role: 'assistant'
      content: ResponseOutputContent[]
    }

    export type ResponseOutputContent = ResponseOutputText

    export interface ResponseOutputText {
      type: 'output_text'
      text: string
      annotations: string[]
    }

    export interface ResponseFunctionToolCall {
      type: 'function_call'
      id: string
      call_id: string
      name: string
      arguments: string
      status: string
    }

    export interface ResponseUsage {
      input_tokens: number
      output_tokens: number
      total_tokens: number
      input_tokens_details?: unknown
      output_tokens_details?: unknown
    }

    export type ResponseStreamEvent = {
      type: string
      [key: string]: unknown
    }

    export interface ResponseCreateParams {
      model: string
      instructions?: string
      input?: string | EasyInputMessage[] | ResponseInputItem[]
      tools?: ResponseCreateParamsTool[]
      max_output_tokens?: number
      temperature?: number
      top_p?: number
      [key: string]: unknown
    }

    export interface EasyInputMessage {
      role: 'developer' | 'system' | 'user' | 'assistant'
      content: string | EasyInputMessageContent[]
    }

    export type EasyInputMessageContent = {
      type: 'input_text'
      text: string
    } | {
      type: 'input_image'
      image_url?: string
    }

    export type ResponseInputItem =
      | EasyInputMessage
      | ResponseInputItemFunctionCall
      | ResponseInputItemFunctionCallOutput

    export interface ResponseInputItemFunctionCall {
      type: 'function_call'
      call_id: string
      name: string
      arguments?: string
    }

    export interface ResponseInputItemFunctionCallOutput {
      type: 'function_call_output'
      call_id: string
      output: string | FunctionCallOutputItem[]
    }

    export interface FunctionCallOutputItem {
      type: 'input_text' | 'input_image' | 'input_file'
      text?: string
      image_url?: string
      file_data?: string
      file_url?: string
      filename?: string
    }

    interface ResponseCreateParamsTool {
      type: 'function'
      name: string
      description?: string
      parameters?: unknown
    }
  }

  export type ReasoningEffort = 'low' | 'medium' | 'high'
}

// Resources module types
export namespace OpenAIResources {
  export type ReasoningEffort = 'low' | 'medium' | 'high'

  export interface ChatCompletionMessageParam {
    role: 'system' | 'user' | 'assistant' | 'tool' | 'function' | 'developer'
    content?: string | null | Array<{ type: string; text?: string; image_url?: { url: string } }>
    tool_calls?: Array<{
      id: string
      type: 'function'
      function: { name: string; arguments: string }
    }>
    tool_call_id?: string
    name?: string
  }

  export interface ChatCompletionAssistantMessageParam extends ChatCompletionMessageParam {
    role: 'assistant'
    content?: string | null | Array<{ type: string; text?: string }>
    reasoning_content?: string | null
  }

  export interface ChatCompletionUserMessageParam extends ChatCompletionMessageParam {
    role: 'user'
  }
}

// Chat Completions Create Params
export namespace OpenAIChatCompletions {
  export interface ChatCompletionCreateParamsBase {
    model: string
    messages: Array<{
      role: 'system' | 'user' | 'assistant' | 'tool' | 'function' | 'developer'
      content: string | null | Array<{ type: string; text?: string; image_url?: { url: string } }>
      tool_calls?: Array<{
        id: string
        type: 'function'
        function: { name: string; arguments: string }
      }>
      tool_call_id?: string
      name?: string
    }>
    tools?: Array<{
      type: 'function'
      function: {
        name: string
        description?: string
        parameters?: unknown
        // 结构化输出开关；缺省表示调用方未声明
        strict?: boolean
      }
    }>
    max_completion_tokens?: number
    max_tokens?: number
    temperature?: number
    top_p?: number
    stop?: string | string[] | null
    reasoning_effort?: 'low' | 'medium' | 'high'
    [key: string]: unknown
  }
}