import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getWallpaperAiTools } from '../../../../aiRuntime/agents/wallpaper/wallpaperTools';
import { aiLogger } from '../../../../logger';

// info 风格匹配请求
export interface WallpaperStyleMatchRequest {
  // info 参考壁纸名称
  wallpaperName: string;
  // info 参考壁纸类型
  wallpaperType?: string;
  // info 匹配数量
  count?: number;
}

// info 风格匹配结果
export interface WallpaperStyleMatchResponse {
  // info 风格分析
  styleAnalysis: string;
  // info 风格标签
  styleTags: string[];
  // info 相似壁纸推荐
  similarWallpapers: Array<{
    name: string;
    type: string;
    similarity: string;
  }>;
}

type WallpaperStyleMatchProps = LogicFuncProps<
  WallpaperStyleMatchResponse,
  WallpaperStyleMatchRequest
>;

// info 风格匹配提示词
const STYLE_MATCH_PROMPT = `你是一个壁纸风格分析助手。根据用户提供的壁纸信息，分析其风格并推荐相似风格的壁纸。

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "styleAnalysis": "对壁纸风格的分析描述",
  "styleTags": ["风格标签1", "风格标签2"],
  "similarWallpapers": [
    {"name": "相似壁纸名称", "type": "壁纸类型", "similarity": "相似度说明"}
  ]
}`;

// info 壁纸风格匹配
export default async function (requestData: WallpaperStyleMatchProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getWallpaperAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    const typeInfo = body.wallpaperType
      ? `，类型为"${body.wallpaperType}"`
      : '';

    const result = await core.generate({
      systemPrompt: STYLE_MATCH_PROMPT,
      userMessage: `请分析壁纸"${body.wallpaperName}"${typeInfo}的风格，并推荐${body.count ?? 3}个相似风格的壁纸`,
      tools,
      rawTools,
      maxSteps: 3,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          styleAnalysis: result.text,
          styleTags: [],
          similarWallpapers: [],
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as WallpaperStyleMatchResponse;

    aiLogger.info(
      `[wallpaper/AI/styleMatch] 风格匹配完成: tags=${parsed.styleTags.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[wallpaper/AI/styleMatch] 风格匹配失败: ${String(error)}`,
    );

    return {
      data: {
        styleAnalysis: '抱歉，风格分析服务暂时不可用，请稍后重试',
        styleTags: [],
        similarWallpapers: [],
      },
    };
  }
}
