import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import type { EdgeIntentResult } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';

// info 意图识别请求
export interface EdgeIntentRequest {
  // info 用户输入的查询文本
  query: string;
  // info 当前标签页 URL（可选）
  tabUrl?: string;
}

// info 意图识别响应
export type EdgeIntentResponse = EdgeIntentResult;

type EdgeIntentProps = LogicFuncProps<EdgeIntentResponse, EdgeIntentRequest>;

// info 使用 prompt 模板识别意图
function buildIntentPrompt(query: string, tabUrl?: string): string {
  return `你是一个 URL 意图分类器。分析用户输入，判断他们的意图。

分类规则：
- 如果输入是完整的 URL（包含 http://、https:// 或 www. 开头），分类为 "url"
- 如果输入看起来像搜索查询（自然语言、关键词、问题），分类为 "search"
- 如果无法确定，分类为 "fallback"

当前页面: ${tabUrl || '无'}

用户输入: "${query}"

请以 JSON 格式返回结果，不要包含其他说明：
{
  "kind": "url" | "search" | "fallback",
  "result": "处理后的结果（如果是 url 返回完整 URL，如果是 search 返回搜索关键词，fallback 返回原始输入）",
  "searchProvider": "建议搜索引擎（可选，仅 search 类型需要，如 bing、google、baidu）",
  "hint": "简短提示（可选）"
}`;
}

// info 解析意图识别 JSON 结果
function parseIntentResult(text: string): EdgeIntentResult {
  // info 尝试从文本中提取 JSON
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {
      kind: 'fallback',
      result: text,
      hint: '无法解析意图，使用原始输入',
    };
  }

  try {
    const parsed = JSON.parse(jsonMatch[0]);

    const kind =
      parsed.kind === 'url' || parsed.kind === 'search'
        ? parsed.kind
        : 'fallback';

    return {
      kind,
      result: parsed.result || text,
      searchProvider: parsed.searchProvider,
      hint: parsed.hint,
    };
  } catch {
    return {
      kind: 'fallback',
      result: text,
      hint: '意图解析失败，使用 fallback',
    };
  }
}

// info Edge AI 意图识别
export default async function (requestData: EdgeIntentProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { query, tabUrl } = body;

  if (!query || !query.trim()) {
    return {
      data: {
        kind: 'fallback' as const,
        result: query || '',
        hint: '查询为空',
      },
    };
  }

  try {
    const core = getAiRuntimeCore();

    // info 使用非流式调用进行意图识别
    const result = await core.generate({
      systemPrompt: buildIntentPrompt(query.trim(), tabUrl),
      userMessage: query.trim(),
      tools: {} as never,
      maxSteps: 1,
    });

    const intentResult = parseIntentResult(result.text);

    aiLogger.info(
      `[edge/AI/intent] 意图识别: query="${query.trim()}", kind=${intentResult.kind}`,
    );

    return { data: intentResult };
  } catch (error) {
    aiLogger.error(`[edge/AI/intent] 意图识别失败: ${String(error)}`);

    // info 意图识别失败不抛异常，回退到 fallback
    return {
      data: {
        kind: 'fallback' as const,
        result: query.trim(),
        hint: `识别失败(${error instanceof Error ? error.message : '未知错误'})，使用 fallback`,
      },
    };
  }
}
