import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getWallpaperAiTools } from '../../../../aiRuntime/agents/wallpaper/wallpaperTools';
import { aiLogger } from '../../../../logger';

// info 关键词生成请求
export interface WallpaperKeywordsRequest {
  // info 用户描述（如"赛博朋克风城市的夜景"）
  description: string;
  // info 关键词数量
  count?: number;
}

// info 关键词生成结果
export interface WallpaperKeywordsResponse {
  // info 生成的关键词列表
  keywords: string[];
  // info 搜索建议
  searchSuggestion: string;
  // info 推荐搜索源
  sources: string[];
}

type WallpaperKeywordsProps = LogicFuncProps<
  WallpaperKeywordsResponse,
  WallpaperKeywordsRequest
>;

// info 关键词生成提示词
const KEYWORDS_PROMPT = `你是一个壁纸搜索关键词生成助手。根据用户的场景描述，生成优化的搜索关键词。

生成关键词时注意：
1. 提取核心元素和风格
2. 添加分辨率限定（如 4K、HD）
3. 考虑中英文关键词
4. 每行一个关键词

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "keywords": ["关键词1", "关键词2", "关键词3", "关键词4", "关键词5"],
  "searchSuggestion": "综合搜索建议",
  "sources": ["Unsplash", "Wallhaven", "Pexels"]
}`;

// info 壁纸关键词生成
export default async function (requestData: WallpaperKeywordsProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getWallpaperAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    const result = await core.generate({
      systemPrompt: KEYWORDS_PROMPT,
      userMessage: `用户描述的壁纸场景：${body.description}${body.count ? `，请生成${body.count}个关键词` : '，请生成5个关键词'}`,
      tools,
      rawTools,
      maxSteps: 3,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          keywords: [],
          searchSuggestion: result.text,
          sources: [],
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as WallpaperKeywordsResponse;

    aiLogger.info(
      `[wallpaper/AI/keywords] 关键词生成完成: count=${parsed.keywords.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[wallpaper/AI/keywords] 关键词生成失败: ${String(error)}`,
    );

    return {
      data: {
        keywords: [],
        searchSuggestion: '抱歉，关键词生成服务暂时不可用，请稍后重试',
        sources: [],
      },
    };
  }
}
