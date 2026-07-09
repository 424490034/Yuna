import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getWallpaperAiTools } from '../../../../aiRuntime/agents/wallpaper/wallpaperTools';
import { aiLogger } from '../../../../logger';

// info 壁纸推荐请求
export interface WallpaperRecommendRequest {
  // info 用户描述（如"山水风景 4K"）
  query: string;
  // info 推荐数量
  count?: number;
}

// info 壁纸推荐结果
export interface WallpaperRecommendResponse {
  // info 推荐理由
  reason: string;
  // info 推荐关键词
  keywords: string[];
  // info 推荐壁纸列表
  recommendations: Array<{
    name: string;
    type: string;
    reason: string;
  }>;
}

type WallpaperRecommendProps = LogicFuncProps<
  WallpaperRecommendResponse,
  WallpaperRecommendRequest
>;

// info 壁纸推荐提示词
const RECOMMEND_PROMPT = `你是一个壁纸推荐助手。根据用户的描述，生成壁纸推荐建议。

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "reason": "推荐理由",
  "keywords": ["关键词1", "关键词2", "关键词3"],
  "recommendations": [
    {"name": "建议搜索的壁纸名称", "type": "壁纸类型", "reason": "推荐此壁纸的原因"}
  ]
}`;

// info 壁纸 AI 推荐
export default async function (requestData: WallpaperRecommendProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getWallpaperAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    const result = await core.generate({
      systemPrompt: RECOMMEND_PROMPT,
      userMessage: `用户想要找的壁纸：${body.query}${body.count ? `，请推荐${body.count}个` : '，请推荐3个'}`,
      tools,
      rawTools,
      maxSteps: 3,
    });

    // info 解析 AI 返回的 JSON
    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          reason: result.text,
          keywords: [],
          recommendations: [],
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as WallpaperRecommendResponse;

    aiLogger.info(
      `[wallpaper/AI/recommend] 推荐完成: keywords=${parsed.keywords.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[wallpaper/AI/recommend] 推荐失败: ${String(error)}`,
    );

    return {
      data: {
        reason: '抱歉，推荐服务暂时不可用，请稍后重试',
        keywords: [],
        recommendations: [],
      },
    };
  }
}
