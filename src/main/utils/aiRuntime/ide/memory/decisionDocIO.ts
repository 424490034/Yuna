/**
 * decisionDocIO — 决策文档读写辅助
 *
 * 首次创建写入带可信度分级的 frontmatter；合并后重建记忆入口索引，
 * 使决策文档可参与记忆索引与相关性精选召回。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  buildMemoryEntrypoint,
  MEMORY_ENTRYPOINT_NAME,
  scanMemoryTopicFiles,
} from './memdir';

/** 决策文档默认头（首次创建时写入） */
export const DECISION_DOC_HEADER = [
  '---',
  'name: 项目决策记录',
  'description: 会话中沉淀的架构/产品/风格决策与约束（自动合并，勿手工重排）',
  'type: project',
  'veracity: inferred',
  'trustTier: DERIVED',
  '---',
  '',
].join('\n');

/** 读取决策文档（缺失回退默认头） */
export async function readDecisionDoc(docPath: string): Promise<string> {
  try {
    return await fs.readFile(docPath, 'utf-8');
  } catch {
    return DECISION_DOC_HEADER;
  }
}

/** 重建记忆入口索引 */
export async function rebuildDecisionMemoryIndex(memoryDir: string): Promise<void> {
  const headers = await scanMemoryTopicFiles(memoryDir);
  await fs.writeFile(
    path.join(memoryDir, MEMORY_ENTRYPOINT_NAME),
    buildMemoryEntrypoint(headers),
    'utf-8',
  );
}
