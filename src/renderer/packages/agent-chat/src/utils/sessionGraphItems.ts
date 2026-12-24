/**
 * sessionGraphItems — assistant 消息子项（思考/正文/工具调用）派生。
 */

import type { SessionGraphBlock } from '../types/sessionGraphTypes';
import type { SessionGraphRow } from './sessionGraphLayout';

/** 分支树子项 */
export interface SessionGraphItem {
  /** 子项 key（行 id + 序号，稳定用于列表） */
  key: string;
  /** 子项类型 */
  kind: SessionGraphBlock['kind'];
  /** 展示文本 */
  text: string;
  /** 是否可回退（跟随所属消息） */
  rewindable: boolean;
}

/**
 * 读取某行的子项列表。
 * @param row 布局行
 * @returns 子项列表；无内容块返回空数组
 */
export function buildRowItems(row: SessionGraphRow): SessionGraphItem[] {
  const blocks = row.node.blocks;
  if (!blocks || blocks.length === 0) {
    return [];
  }
  return blocks.map((block, index) => ({
    key: `${row.id}:${index}`,
    kind: block.kind,
    text: block.text,
    rewindable: row.rewindable,
  }));
}
