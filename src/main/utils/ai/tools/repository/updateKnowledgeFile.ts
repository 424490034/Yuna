import * as z from 'zod';
import * as fs from 'fs';
import * as path from 'path';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { reindexItem } from './ReindexService';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 更新知识库文件参数类型 */
type UpdateKnowledgeFileParams = {
  repositoryId: string;
  filePath: string;
  content: string;
};

/** 更新知识库文件参数 Schema */
const parameters = z.object({
  repositoryId: z.string().describe('知识库ID'),
  filePath: z.string().describe('文档路径，可以是绝对路径（需在知识库根目录下）或相对路径'),
  content: z.string().describe('要写入文件的完整内容'),
});

/** 更新知识库文件工具 */
export const updateKnowledgeFile: AnyAgentTool<UpdateKnowledgeFileParams> = {
  name: 'updateKnowledgeFile',
  description:
    '更新或修改私人知识库中特定文档的内容。当需要修改待办事项、更新文档或保存笔记到知识库时使用。这将覆盖原有文件内容。',
  parameters,
  execute: async (params: UpdateKnowledgeFileParams) => {
    const { repositoryId, filePath, content } = params;

    try {
      // 查找特定知识库
      const id = Number(repositoryId);

      if (isNaN(id)) {
        return `无效的知识库ID: ${repositoryId}`;
      }

      const repo = await AIKnowledgeStore.getKnowledgeDetail(id);

      if (!repo) {
        return `未找到ID为 ${repositoryId} 的知识库。`;
      }

      let fullPath = filePath;

      // 如果不是绝对路径，则拼接根目录
      if (!path.isAbsolute(filePath)) {
        fullPath = path.join(repo.rootPath, filePath);
      }

      // 简单规范化路径以进行检查
      const normalizedFullPath = path.normalize(fullPath);
      const normalizedRoot = path.normalize(repo.rootPath);

      // 安全检查，防止写入到目录外
      if (!normalizedFullPath.startsWith(normalizedRoot)) {
        return `非法路径访问: ${filePath} 不在知识库根目录 ${repo.rootPath} 下。`;
      }

      // 确保目录存在
      const dir = path.dirname(normalizedFullPath);

      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      fs.writeFileSync(normalizedFullPath, content, 'utf-8');

      // info 写入后触发完整的重新索引（文件 → 分块 → 向量化 → 存储）
      try {
        const items = await AIKnowledgeStore.getItemsByBaseId(repo.id);
        const targetItem = items.find((i) => i.path === filePath);
        if (targetItem) {
          // info 异步触发重新索引，不阻塞文件写入响应
          reindexItem(repo, targetItem.id, fullPath).catch(() => {
            // info 索引失败不影响文件写入结果
          });
        }
      } catch {
        // info 索引更新失败不影响文件写入结果
      }

      return `文件已成功更新: ${normalizedFullPath}`;
    } catch (error) {
      return `更新文件失败: ${String(error)}`;
    }
  },
};
