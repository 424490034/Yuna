/**
 * @oh-my-pi/snapcompact 最小类型声明：
 * 运行时由 Bun worker 从 IDE staging 依赖加载，主仓仅做类型检查。
 */

declare module '@oh-my-pi/snapcompact' {
  /** 归档输入消息 */
  export interface SnapcompactMessage {
    role: string;
    content: string;
  }

  /** 文件操作集合 */
  export interface SnapcompactFileOps {
    read: Set<string>;
    written: Set<string>;
    edited: Set<string>;
  }

  /** 归档准备参数 */
  export interface SnapcompactPreparation<TMessage = SnapcompactMessage> {
    firstKeptEntryId: string;
    messagesToSummarize: TMessage[];
    turnPrefixMessages: TMessage[];
    tokensBefore: number;
    previousSummary?: string;
    previousPreserveData?: Record<string, unknown>;
    fileOps: SnapcompactFileOps;
  }

  /** 归档结果 */
  export interface SnapcompactResult {
    summary: string;
    firstKeptEntryId: string;
    tokensBefore: number;
    preserveData?: Record<string, unknown>;
  }

  /** 归档帧 */
  export interface SnapcompactFrame {
    data: string;
    mimeType: string;
    detail?: string;
  }

  /** 归档视图 */
  export interface SnapcompactArchive {
    frames: SnapcompactFrame[];
    totalChars: number;
    truncatedChars: number;
    /** 归档保存的完整源文本（读取方无图像输入时以此替代帧） */
    text?: string;
    /** 归档文本首段 */
    textHead?: string;
    /** 归档文本尾段 */
    textTail?: string;
  }

  /** 按读取方视角重排后的归档视图 */
  export interface SnapcompactArchiveView {
    /** 该读取方视角下的摘要 */
    summary: string;
    /** 该读取方视角下的归档 */
    archive: SnapcompactArchive;
  }

  /** 无图像输入读取方的视图选项 */
  export interface SnapcompactViewWithoutFramesOptions {
    /** false 表示读取方同时不要推理内容（默认包含） */
    includeThinking?: boolean;
    /** 读取方最多读取的归档字符数（超出丢弃中段、保留两端） */
    maxChars?: number;
  }

  /** 归档内容块 */
  export type SnapcompactHistoryBlock =
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string; detail?: string };

  /** 渲染选项 */
  export interface SnapcompactOptions {
    model?: { id?: string; api?: string };
    maxFrames?: number;
  }

  /** 执行本地归档压缩 */
  export function compact<TMessage = SnapcompactMessage>(
    preparation: SnapcompactPreparation<TMessage>,
    options?: SnapcompactOptions,
  ): Promise<SnapcompactResult>;

  /** 读取归档视图 */
  export function getPreservedArchive(
    preserveData: Record<string, unknown>,
  ): SnapcompactArchive | undefined;

  /** 重建归档内容块 */
  export function historyBlocks(
    archive: SnapcompactArchive,
  ): SnapcompactHistoryBlock[];

  /** 无图像输入读取方的视图：用归档文本替代图像帧 */
  export function viewWithoutFrames(
    summary: string,
    archive: SnapcompactArchive,
    options?: SnapcompactViewWithoutFramesOptions,
  ): SnapcompactArchiveView;

  /** 单帧 token 估算 */
  export const FRAME_TOKEN_ESTIMATE: number;
}
