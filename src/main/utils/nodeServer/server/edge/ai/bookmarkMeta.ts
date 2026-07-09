import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import type { BookmarkMetaResult } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';

// info 书签元数据生成请求
export interface BookmarkMetaRequest {
  // info 书签标题
  title: string;
  // info 书签 URL
  url: string;
  // info 页面 meta description（可选）
  metaDescription?: string;
}

// info 书签元数据生成响应
export type BookmarkMetaResponse = BookmarkMetaResult;

type BookmarkMetaProps = LogicFuncProps<BookmarkMetaResponse, BookmarkMetaRequest>;

// info 构建书签元数据 prompt
function buildBookmarkMetaPrompt(
  title: string,
  url: string,
  metaDescription?: string,
): string {
  return `你是一个书签管理助手。根据以下信息生成书签描述和标签。

标题: ${title}
URL: ${url}
${metaDescription ? `页面描述: ${metaDescription}` : ''}

请以 JSON 格式返回，不要包含其他内容：
{
  "description": "简洁的书签描述（一句话，不超过 50 字）",
  "tags": ["标签1", "标签2", "标签3"]
}

标签要求：
- 返回 1-5 个标签
- 每个标签不超过 10 字
- 标签应反映页面内容和类别`;
}

// info 解析书签元数据 JSON
function parseBookmarkMetaResult(text: string): BookmarkMetaResult {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { description: '', tags: [] };
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      description: typeof parsed.description === 'string' ? parsed.description : '',
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.filter((t: unknown) => typeof t === 'string').slice(0, 5)
        : [],
    };
  } catch {
    return { description: '', tags: [] };
  }
}

// info Edge AI 书签元数据生成
export default async function (requestData: BookmarkMetaProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { title, url, metaDescription } = body;

  if (!title || !url) {
    return {
      data: { description: '', tags: [] },
    };
  }

  try {
    const core = getAiRuntimeCore();

    // info 使用非流式调用生成书签元数据
    const result = await core.generate({
      systemPrompt: '你是浏览器书签管理助手。',
      userMessage: buildBookmarkMetaPrompt(title, url, metaDescription),
      tools: {} as never,
      maxSteps: 1,
    });

    const metaResult = parseBookmarkMetaResult(result.text);

    aiLogger.info(
      `[edge/AI/bookmarkMeta] 生成元数据: title="${title}", tags=${metaResult.tags.length}`,
    );

    return { data: metaResult };
  } catch (error) {
    aiLogger.error(
      `[edge/AI/bookmarkMeta] 生成失败: ${String(error)}`,
    );

    return {
      data: { description: '', tags: [] },
    };
  }
}
