/** 与 DSH 官方模型流协议一致的公开结构。 */
import type { DshJsonObject, DshJsonValue, DshTokenUsage } from './dshSessionEventTypes';

/** 一条模型流块的原始到达时间。 */
export interface DshTimedStreamChunk {
  readonly time: number;
  readonly chunk: DshStreamChunk;
}

/** 模型流允许出现的块类型；插件可扩展内容块类型。 */
export type DshContentBlockType =
  | 'text'
  | 'reasoning'
  | 'image'
  | 'file'
  | 'tool-call'
  | 'tool-addition'
  | 'tool-removal'
  | (string & Record<never, never>);

/** 插件扩展的结束原因；除非空 kind 外保持无损 JSON。 */
export interface DshCustomFinishReason extends DshJsonObject {
  readonly kind: string;
}

/** 模型流结束原因；扩展原因必须保留自己的 kind。 */
export type DshFinishReason =
  | { readonly kind: 'stop' }
  | { readonly kind: 'tool-calls' }
  | { readonly kind: 'max-tokens' }
  | { readonly kind: 'aborted' | 'error'; readonly failure: DshLlmFailure }
  | DshCustomFinishReason;

/** 可由适配器记录的模型失败事实。 */
export interface DshLlmFailure {
  readonly message: string;
  readonly code: string;
  readonly status?: number;
  readonly providerRetryAfterMs?: number;
  readonly requestId?: string;
  readonly offloadImages?: number;
}

/** DSH 图像附件引用允许的媒体类型。 */
export type DshImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

/** 持久图像附件的公开引用。 */
export interface DshImageAttachmentRef {
  readonly attachmentId: string;
  readonly mediaType: DshImageMediaType;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly name?: string;
  readonly originalDimensions?: {
    readonly width: number;
    readonly height: number;
  };
}

/** 持久文件附件的公开引用。 */
export interface DshFileAttachmentRef {
  readonly attachmentId: string;
  readonly name: string;
  readonly bytes: number;
}

/** 插件扩展内容块；除非空 type 外保持无损 JSON。 */
export interface DshCustomContentBlock extends DshJsonObject {
  readonly type: string;
}

/** DSH 官方已知内容块；其余由插件扩展。 */
export type DshContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'reasoning'; readonly text: string }
  | { readonly type: 'image'; readonly attachment: DshImageAttachmentRef; readonly offloaded?: true }
  | { readonly type: 'file'; readonly attachment: DshFileAttachmentRef }
  | { readonly type: 'tool-call'; readonly id: string; readonly name: string; readonly arguments: string }
  | { readonly type: 'tool-addition'; readonly toolName: string }
  | { readonly type: 'tool-removal'; readonly toolName: string }
  | DshCustomContentBlock;

/** 响应级或逐块级适配器重放元数据。 */
export interface DshReplayEnvelope {
  readonly response: DshJsonValue;
  readonly blocks?: readonly DshJsonValue[];
}

/** 官方流协议中的全部块。 */
export type DshStreamChunk =
  | { readonly type: 'block-start'; readonly index: number; readonly blockType: DshContentBlockType }
  | { readonly type: 'text-delta'; readonly index: number; readonly text: string }
  | { readonly type: 'reasoning-delta'; readonly index: number; readonly text: string }
  | {
    readonly type: 'tool-call-delta';
    readonly index: number;
    readonly id: string;
    readonly name?: string;
    readonly argumentsDelta: string;
  }
  | { readonly type: 'block-end'; readonly index: number; readonly block: DshContentBlock }
  | { readonly type: 'usage'; readonly usage: DshTokenUsage }
  | {
    readonly type: 'finish';
    readonly reason: DshFinishReason;
    readonly replayState?: DshReplayEnvelope;
  };

/** 一次助手尝试的无损压缩流记录。 */
export type DshAssistantStreamRecord =
  | {
    readonly type: 'text-chunks';
    readonly time0: number;
    readonly index: number;
    readonly dt: readonly number[];
    readonly texts: readonly string[];
  }
  | {
    readonly type: 'reasoning-chunks';
    readonly time0: number;
    readonly index: number;
    readonly dt: readonly number[];
    readonly texts: readonly string[];
  }
  | {
    readonly type: 'tool-call-chunks';
    readonly time0: number;
    readonly index: number;
    readonly dt: readonly number[];
    readonly id: string;
    readonly name?: string;
    readonly args: readonly string[];
  }
  | { readonly type: 'chunk'; readonly time: number; readonly chunk: DshStreamChunk };

/** 流丢失或无法证明时的机器可读诊断。 */
export interface DshAssistantStreamDiagnostic {
  readonly code: string;
  readonly message: string;
  readonly partType?: string;
}

