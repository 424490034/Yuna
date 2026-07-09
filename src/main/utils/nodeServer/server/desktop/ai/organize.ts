import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getDesktopAiTools } from '../../../../aiRuntime/agents/desktop/desktopTools';
import { aiLogger } from '../../../../logger';

// info 桌面整理请求
export interface DesktopOrganizeRequest {
  // info 目标目录路径
  targetPath: string;
  // info 整理策略（group/rename/archive）
  strategy?: 'group' | 'rename' | 'archive' | 'all';
}

// info 桌面整理建议项
export interface OrganizeSuggestion {
  // info 原文件路径
  sourcePath: string;
  // info 建议目标路径
  suggestedPath: string;
  // info 操作类型
  action: 'move' | 'rename' | 'archive' | 'delete' | 'keep';
  // info 操作理由
  reason: string;
}

// info 桌面整理响应
export interface DesktopOrganizeResponse {
  // info 整理摘要
  summary: string;
  // info 建议列表
  suggestions: OrganizeSuggestion[];
  // info 分类统计
  categoryStats: Record<string, number>;
}

type DesktopOrganizeProps = LogicFuncProps<
  DesktopOrganizeResponse,
  DesktopOrganizeRequest
>;

// info 桌面整理提示词
const ORGANIZE_PROMPT = `你是一个桌面文件整理助手。分析目录中的文件，给出整理建议。

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "summary": "整理摘要说明",
  "suggestions": [
    {
      "sourcePath": "文件原路径",
      "suggestedPath": "建议移动到的路径",
      "action": "move|rename|archive|delete|keep",
      "reason": "操作理由"
    }
  ],
  "categoryStats": {
    "图片": 10,
    "文档": 5,
    "视频": 3,
    "其他": 2
  }
}

整理原则：
1. 按文件类型（图片/文档/视频/压缩包/程序/其他）创建子文件夹
2. 重复文件建议删除
3. 临时文件建议归档
4. 保持文件名清晰可读`;

// info 桌面文件整理
export default async function (requestData: DesktopOrganizeProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getDesktopAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    const strategyInfo =
      body.strategy && body.strategy !== 'all'
        ? `，请重点执行"${body.strategy}"策略`
        : '';

    const result = await core.generate({
      systemPrompt: ORGANIZE_PROMPT,
      userMessage: `请分析并整理目录 "${body.targetPath}" 中的文件${strategyInfo}。先列出目录内容，再给出整理建议。`,
      tools,
      rawTools,
      maxSteps: 5,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          summary: result.text,
          suggestions: [],
          categoryStats: {},
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as DesktopOrganizeResponse;

    aiLogger.info(
      `[desktop/AI/organize] 整理完成: suggestions=${parsed.suggestions.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[desktop/AI/organize] 整理失败: ${String(error)}`,
    );

    return {
      data: {
        summary: '抱歉，文件整理服务暂时不可用，请稍后重试',
        suggestions: [],
        categoryStats: {},
      },
    };
  }
}
