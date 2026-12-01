/**
 * memeMarker — 气泡文案内嵌配图标记解析。
 *
 * 对话回复配表情包时在正文末尾追加「（配图：<名称>）」一行；
 * 本模块把该标记从正文拆出，供气泡把贴纸渲染为图片而非纯文字标识。
 */

/** 配图标记正则（行首可带换行；仅匹配末尾一行） */
const MEME_MARKER_PATTERN = /\n?（配图：([^）]+)）\s*$/;

/** 拆分结果（正文 + 贴纸名；无标记时贴纸名为空串） */
export interface SplitMemeResult {
  /** 去掉配图标记后的正文 */
  text: string;
  /** 贴纸名称（不含扩展名；空串=无配图） */
  memeName: string;
}

/** 从气泡文案拆出配图标记（无标记时原样返回文案） */
export const splitMemeMarker = (message: string): SplitMemeResult => {
  if (!message) {
    return { text: '', memeName: '' };
  }
  /** 标记匹配结果 */
  const match = MEME_MARKER_PATTERN.exec(message);
  if (!match) {
    return { text: message, memeName: '' };
  }
  return {
    text: message.slice(0, match.index),
    memeName: match[1].trim(),
  };
};
