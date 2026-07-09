import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getDesktopAiTools } from '../../../../aiRuntime/agents/desktop/desktopTools';
import { aiLogger } from '../../../../logger';

// info 动态壁纸建议请求
export interface WallpaperSuggestRequest {
  // info 用户浏览历史
  recentTopics?: string[];
  // info 当前时间（用于时间相关建议）
  timeOfDay?: 'morning' | 'afternoon' | 'evening' | 'night';
  // info 用户偏好
  preferences?: string[];
}

// info 动态壁纸建议结果
export interface WallpaperSuggestion {
  // info 壁纸主题
  theme: string;
  // info 壁纸风格
  style: string;
  // info 推荐理由
  reason: string;
  // info 搜索关键词
  keywords: string[];
  // info 优先级
  priority: number;
}

// info 动态壁纸建议响应
export interface WallpaperSuggestResponse {
  // info 建议摘要
  summary: string;
  // info 建议列表
  suggestions: WallpaperSuggestion[];
  // info 时效性建议
  timeBasedSuggestion?: WallpaperSuggestion;
}

type WallpaperSuggestProps = LogicFuncProps<
  WallpaperSuggestResponse,
  WallpaperSuggestRequest
>;

// info 动态壁纸建议提示词
const SUGGEST_PROMPT = `你是一个动态桌面壁纸推荐助手。根据用户的使用习惯、偏好和时间信息，推荐合适的壁纸。

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "summary": "推荐摘要说明",
  "suggestions": [
    {
      "theme": "壁纸主题",
      "style": "壁纸风格",
      "reason": "推荐理由",
      "keywords": ["搜索关键词1", "搜索关键词2"],
      "priority": 1
    }
  ],
  "timeBasedSuggestion": {
    "theme": "基于当前时间的推荐主题",
    "style": "风格",
    "reason": "推荐理由",
    "keywords": ["关键词"],
    "priority": 1
  }
}

壁纸风格参考：自然风景、城市建筑、抽象艺术、科技未来、极简主义、复古胶片、赛博朋克、水墨国风、暗色系列、动漫二次元`;

// info 动态壁纸建议
export default async function (requestData: WallpaperSuggestProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getDesktopAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    let promptParts = '请根据以下信息推荐动态桌面壁纸：\n';

    if (body.recentTopics && body.recentTopics.length > 0) {
      promptParts += `近期浏览内容：${body.recentTopics.join('、')}\n`;
    }

    if (body.timeOfDay) {
      const timeLabelMap: Record<string, string> = {
        morning: '早晨',
        afternoon: '下午',
        evening: '傍晚',
        night: '夜晚',
      };
      const timeLabel = timeLabelMap[body.timeOfDay];
      promptParts += `当前时间段：${timeLabel}\n`;
    }

    if (body.preferences && body.preferences.length > 0) {
      promptParts += `用户偏好：${body.preferences.join('、')}\n`;
    }

    const result = await core.generate({
      systemPrompt: SUGGEST_PROMPT,
      userMessage: promptParts || '请推荐适合当前季节的动态桌面壁纸',
      tools,
      rawTools,
      maxSteps: 3,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          summary: result.text,
          suggestions: [],
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as WallpaperSuggestResponse;

    aiLogger.info(
      `[desktop/AI/wallpaperSuggest] 建议生成完成: items=${parsed.suggestions.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[desktop/AI/wallpaperSuggest] 建议生成失败: ${String(error)}`,
    );

    return {
      data: {
        summary: '抱歉，壁纸建议服务暂时不可用，请稍后重试',
        suggestions: [],
      },
    };
  }
}
