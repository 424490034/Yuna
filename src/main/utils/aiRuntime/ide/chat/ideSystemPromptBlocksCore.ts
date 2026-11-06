/**
 * ideSystemPromptBlocksCore — system 提示词显式分块纯核心（无 IO）。
 *
 * 按 static / project 两类 block 组织 system 主体，保留各自独立缓存断点语义；
 * 预算裁剪按 block 粒度执行，避免把项目段误并入静态段。
 */

import { SYSTEM_PROMPT_BUDGET_BYTES } from './agentMessagePrepCore';

/** system 提示词 block 归属：静态段跨线程稳定，项目段随工作区/会话变化 */
export type IdePromptBlockBucket = 'static' | 'project';

/** system 提示词单块 */
export interface IdePromptBlock {
  /** 归属缓存段 */
  bucket: IdePromptBlockBucket;
  /** 段标识（日志与测试定位用） */
  id: string;
  /** 段文本 */
  text: string;
}

/** 分块装配结果 */
export interface IdeSystemPromptLayout {
  /** 静态段文本（独立缓存断点） */
  staticText: string;
  /** 项目段文本（独立缓存断点） */
  projectText: string;
  /** 实际保留的块（含预算裁剪结果） */
  blocks: IdePromptBlock[];
}

/** 预算裁剪警告后缀 */
function budgetWarning(dropped: number, budgetBytes: number): string {
  return `…（系统提示超过 ${Math.round(budgetBytes / 1024)}KB 预算，已省略 ${dropped} 个上下文段；需要细节时用 glob/grep/read 检索）`;
}

/**
 * 按 block 粒度执行总预算裁剪并合并 static/project 文本。
 * 首块恒保留；超预算块跳过；有裁剪时把警告追加到最后一个保留块。
 * @param blocks 待装配块（按优先级排序）
 * @param budgetBytes 总预算字节（缺省 96KB）
 * @returns 分块装配结果
 */
export function composeIdeSystemPromptBlocks(
  blocks: readonly IdePromptBlock[],
  budgetBytes = SYSTEM_PROMPT_BUDGET_BYTES,
): IdeSystemPromptLayout {
  const kept: IdePromptBlock[] = [];
  let used = 0;
  let dropped = 0;
  for (const block of blocks) {
    const text = block.text;
    if (!text || !text.trim()) {
      continue;
    }
    const cost = Buffer.byteLength(text, 'utf8');
    if (kept.length > 0 && used + cost > budgetBytes) {
      dropped += 1;
      continue;
    }
    kept.push({ ...block, text });
    used += cost + 2;
  }
  if (dropped > 0 && kept.length > 0) {
    const last = kept[kept.length - 1];
    kept[kept.length - 1] = {
      ...last,
      text: `${last.text}\n\n${budgetWarning(dropped, budgetBytes)}`,
    };
  }
  return {
    staticText: kept
      .filter((block) => block.bucket === 'static')
      .map((block) => block.text)
      .join('\n\n'),
    projectText: kept
      .filter((block) => block.bucket === 'project')
      .map((block) => block.text)
      .join('\n\n'),
    blocks: kept,
  };
}

/**
 * 格式化分块体积日志（id=字符数），供 system 分段观测。
 * @param blocks 已装配块
 * @returns 逗号分隔的体积清单
 */
export function describePromptBlockSizes(blocks: readonly IdePromptBlock[]): string {
  return blocks.map((block) => `${block.id}=${block.text.length}`).join(',');
}
