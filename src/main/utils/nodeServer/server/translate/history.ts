// info 翻译历史记录 CRUD handler
// info 提供翻译历史记录的增删查清操作，基于 JSON 文件存储
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import { translateHistoryService } from '../../../aiRuntime/translate';
import { aiLogger } from '../../../logger';

// info 添加翻译历史
export async function handleAdd(requestData: { requestBody: { body: Record<string, unknown> } }): Promise<{ data: { success: boolean; id: string } }> {
  const { body } = requestData.requestBody as { body: { sourceText: string; targetText: string; sourceLanguage: string; targetLanguage: string } };
  const item = await translateHistoryService.add({
    sourceText: body.sourceText,
    targetText: body.targetText,
    sourceLanguage: body.sourceLanguage,
    targetLanguage: body.targetLanguage,
  });
  return { data: { success: true, id: item.id } };
}

// info 获取翻译历史列表
export async function handleList(): Promise<{ data: { list: unknown[] } }> {
  const list = await translateHistoryService.list();
  return { data: { list } };
}

// info 删除单条翻译历史
export async function handleDelete(requestData: { requestBody: { body: { id: string } } }): Promise<{ data: { success: boolean } }> {
  const { body } = requestData.requestBody;
  const success = await translateHistoryService.delete(body.id);
  return { data: { success } };
}

// info 清空翻译历史
export async function handleClear(): Promise<{ data: { success: boolean } }> {
  await translateHistoryService.clear();
  return { data: { success: true } };
}

// info 导出翻译结果到笔记文件
export async function handleExport(requestData: { requestBody: { body: { content: string; sourceText?: string; sourceLanguage?: string; targetLanguage?: string } } }): Promise<{ data: { success: boolean; filePath?: string; error?: string } }> {
  const { body } = requestData.requestBody;
  const { content, sourceText, sourceLanguage, targetLanguage } = body;

  if (!content) {
    return { data: { success: false, error: '导出内容为空' } };
  }

  try {
    // info 在 userData 下创建 translate-exports 目录
    const userDataPath = app.getPath('userData');
    const exportDir = join(userDataPath, 'translate-exports');
    if (!existsSync(exportDir)) {
      mkdirSync(exportDir, { recursive: true });
    }

    // info 生成文件名: translation-{timestamp}-{random}.md
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8);
    const fileName = `translation-${timestamp}-${random}.md`;
    const filePath = join(exportDir, fileName);

    // info 构建 Markdown 内容
    const header = [
      '---',
      `created: ${new Date().toISOString()}`,
      `sourceLanguage: ${sourceLanguage || 'auto'}`,
      `targetLanguage: ${targetLanguage || 'auto'}`,
      '---',
      '',
    ].join('\n');

    const sourceSection = sourceText
      ? [`## 原文\n\n${sourceText}\n\n---\n\n`]
      : [];
    const markdownContent = header + sourceSection.join('') + '## 翻译结果\n\n' + content;

    writeFileSync(filePath, markdownContent, 'utf-8');
    aiLogger.info(`[translate] 导出翻译结果到笔记: ${filePath}`);

    return { data: { success: true, filePath } };
  } catch (err) {
    aiLogger.error(`[translate] 导出翻译结果失败: ${String(err)}`);
    return { data: { success: false, error: `导出失败: ${(err as Error).message}` } };
  }
}