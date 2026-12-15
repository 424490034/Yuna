/**
 * toolCallView — 工具调用视图槽位（tool.call.toolview）的宿主数据适配与交互钩子。
 *
 * 把宿主工具段（ToolCallSegment）映射为官方工具视图消费的三阶段数据：
 *   - preparing：参数未收齐（宿主无此阶段）
 *   - start：参数已收齐、结果未到
 *   - result：结果已落定（含文本内容与错误态）
 */
import { useCallback, useMemo, useState } from 'react';
import type { ToolCallSegment } from '../../utils/agentChatSegments';

/** 参数懒读取视图（官方 PartialArguments 消费子集） */
export interface ToolCallArgsView {
  /** 字段是否完整到达 */
  complete: (key: string) => boolean;
  /** 读取字段文本（非字符串返回 undefined） */
  text: (key: string) => string | undefined;
  /** 读取字段解析值 */
  value: (key: string) => unknown;
  /** 字段是否存在 */
  has: (key: string) => boolean;
  /** 全部字段名 */
  keys: () => readonly string[];
  /** 参数流是否已封口（宿主恒为完整参数） */
  closed: () => boolean;
  /** 闭合标记 */
  isSealed: boolean;
  /** 解析失败标记（宿主参数已解析，恒为 false） */
  invalid: boolean;
}

/** 工具结果内容项（文本与图片附件） */
export type ToolCallContentItem =
  | { type: 'text'; text: string }
  | { type: 'image'; attachment: Record<string, unknown> };

/** 工具阶段块（start / result 两阶段） */
export type ToolCallBlockView =
  | {
      phase: 'start';
      callId: string;
      name: string;
      turn: number;
      step: number;
      time: number;
      subCalls: readonly unknown[];
      args: ToolCallArgsView;
      argsRaw: string;
    }
  | {
      kind: 'tool-result';
      seq: number;
      time: number;
      callId: string;
      name: string;
      args: ToolCallArgsView;
      call: { name: string; argsRaw: string } | null;
      callTime: number | null;
      content: readonly ToolCallContentItem[];
      isError: boolean;
      error?: { name: string; code: string; reason?: string };
      subCalls: readonly unknown[];
    };

/** 工具视图 owner props（官方 keyed 槽位入参） */
export interface ToolCallViewOwnerProps {
  /** 阶段 */
  phase: 'start' | 'result';
  /** 阶段数据 */
  block: ToolCallBlockView;
  /** 调用标识 */
  callId: string;
  /** 线工具名 */
  toolName: string;
  /** 打开文件回调 */
  openFile: (path: string, options?: { line?: number }) => void;
  /** 图片加载器（宿主文本内容下不会被调用） */
  loadImage: (attachment: unknown) => Promise<unknown>;
  /** 独立展开态钩子 */
  useDisclosure: () => {
    expanded: boolean;
    setExpanded: (open: boolean) => void;
    toggle: () => void;
  };
}

/**
 * 由已解析参数构造懒读取视图
 *
 * @param args 完整参数对象
 * @returns 参数懒读取视图
 */
export function createToolCallArgsView(args: Record<string, unknown>): ToolCallArgsView {
  const source = args ?? {};
  const keys = Object.keys(source);
  return {
    complete: (key: string): boolean => Object.prototype.hasOwnProperty.call(source, key),
    text: (key: string): string | undefined => {
      const value = source[key];
      return typeof value === 'string' ? value : undefined;
    },
    value: (key: string): unknown => source[key],
    has: (key: string): boolean => Object.prototype.hasOwnProperty.call(source, key),
    keys: (): readonly string[] => keys,
    closed: (): boolean => true,
    isSealed: true,
    invalid: false,
  };
}

/**
 * 独立展开态钩子（每次调用拥有自己的开合状态）
 *
 * @returns 展开态与切换函数
 */
export function useToolCallDisclosure(): {
  expanded: boolean;
  setExpanded: (open: boolean) => void;
  toggle: () => void;
} {
  const [expanded, setExpanded] = useState(false);
  const toggle = useCallback(() => {
    setExpanded((value) => !value);
  }, []);
  return useMemo(
    () => ({ expanded, setExpanded, toggle }),
    [expanded, toggle],
  );
}

/**
 * 工具图片加载器（校验附件引用是否可解析）
 *
 * @param attachment 图片附件引用
 * @returns 附件引用本身（可加载）
 */
export async function loadToolCallImage(attachment: unknown): Promise<unknown> {
  if (!attachment || typeof attachment !== 'object') {
    throw new Error('tool-call-image-unavailable');
  }
  const record = attachment as Record<string, unknown>;
  const attachmentId = typeof record.attachmentId === 'string' ? record.attachmentId : '';
  if (!attachmentId) {
    throw new Error('tool-call-image-unavailable');
  }
  return attachment;
}

/**
 * 构造工具视图 owner props
 *
 * @param segment 工具调用段
 * @param onOpenFile 打开文件回调
 * @returns 阶段、块数据与标准回调
 */
export function buildToolCallViewProps(
  segment: ToolCallSegment,
  onOpenFile?: (path: string, revealLine?: number) => void,
): ToolCallViewOwnerProps {
  const args = segment.args ?? {};
  const argsView = createToolCallArgsView(args);
  const argsRaw = JSON.stringify(args);
  const callId = segment.callId ?? `${segment.name}:${argsRaw}`;
  const settled = segment.result !== undefined;
  const isError = segment.success === false;
  const resultText = typeof segment.result === 'string' ? segment.result : '';
  const content: ToolCallContentItem[] = settled && resultText.length > 0
    ? [{ type: 'text', text: resultText }]
    : [];
  const openFile = (path: string, options?: { line?: number }): void => {
    onOpenFile?.(path, options?.line);
  };
  if (settled) {
    return {
      phase: 'result',
      toolName: segment.name,
      callId,
      openFile,
      loadImage: loadToolCallImage,
      useDisclosure: useToolCallDisclosure,
      block: {
        kind: 'tool-result',
        seq: 0,
        time: 0,
        callId,
        name: segment.name,
        args: argsView,
        call: { name: segment.name, argsRaw },
        callTime: null,
        content,
        isError,
        subCalls: [],
      },
    };
  }
  return {
    phase: 'start',
    toolName: segment.name,
    callId,
    openFile,
    loadImage: loadToolCallImage,
    useDisclosure: useToolCallDisclosure,
    block: {
      phase: 'start',
      callId,
      name: segment.name,
      turn: 0,
      step: 0,
      time: 0,
      subCalls: [],
      args: argsView,
      argsRaw,
    },
  };
}
