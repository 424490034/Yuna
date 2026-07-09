import type { LogicFuncProps } from '../../../router';
import { getAiRuntimeCore } from '../../../../aiRuntime/core/AiRuntimeCore';
import { createToolAdapter } from '../../../../aiRuntime/core/toolAdapter';
import { getDesktopAiTools } from '../../../../aiRuntime/agents/desktop/desktopTools';
import { aiLogger } from '../../../../logger';

// info 智能分类请求
export interface DesktopClassifyRequest {
  // info 待分类文件路径列表
  filePaths: string[];
  // info 分类维度（type/date/size/content）
  dimension?: 'type' | 'date' | 'size' | 'content';
}

// info 文件分类结果
export interface FileClassification {
  // info 文件路径
  path: string;
  // info 文件名称
  name: string;
  // info 文件类型
  fileType: string;
  // info 分类标签
  category: string;
  // info 子分类
  subCategory?: string;
  // info 标签列表
  tags: string[];
  // info 置信度
  confidence: number;
}

// info 智能分类响应
export interface DesktopClassifyResponse {
  // info 分类摘要
  summary: string;
  // info 分类结果列表
  classifications: FileClassification[];
  // info 分类体系
  categoryTree: Record<string, string[]>;
}

type DesktopClassifyProps = LogicFuncProps<
  DesktopClassifyResponse,
  DesktopClassifyRequest
>;

// info 智能分类提示词
const CLASSIFY_PROMPT = `你是一个文件智能分类助手。分析给定的文件列表，按内容、类型、用途进行智能分类。

请按以下JSON格式返回（不要包含markdown代码块标记）：
{
  "summary": "分类摘要说明",
  "classifications": [
    {
      "path": "文件路径",
      "name": "文件名称",
      "fileType": "文件扩展名",
      "category": "主分类",
      "subCategory": "子分类",
      "tags": ["标签1", "标签2"],
      "confidence": 0.95
    }
  ],
  "categoryTree": {
    "工作文档": ["报告", "合同", "会议记录"],
    "个人资料": ["照片", "证件", "账单"]
  }
}

分类体系建议：
- 工作文档（报告/合同/会议记录/技术文档/代码）
- 个人资料（照片/证件/账单/健康记录）
- 媒体文件（图片/视频/音频/设计稿）
- 软件工具（安装包/插件/配置文件/脚本）
- 临时文件（下载/缓存/日志/备份）`;

// info 文件智能分类
export default async function (requestData: DesktopClassifyProps) {
  const {
    requestBody: { body },
  } = requestData;

  const core = getAiRuntimeCore();
  const rawTools = getDesktopAiTools();
  const tools = createToolAdapter(rawTools);

  try {
    const dimensionInfo = body.dimension
      ? `，请按"${body.dimension}"维度分类`
      : '';

    const fileListStr = body.filePaths
      .map((p: string, i: number) => `${i + 1}. ${p}`)
      .join('\n');

    const result = await core.generate({
      systemPrompt: CLASSIFY_PROMPT,
      userMessage: `请对以下文件进行智能分类${dimensionInfo}：\n\n${fileListStr}`,
      tools,
      rawTools,
      maxSteps: 3,
    });

    const jsonMatch = result.text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return {
        data: {
          summary: result.text,
          classifications: [],
          categoryTree: {},
        },
      };
    }

    const parsed = JSON.parse(jsonMatch[0]) as DesktopClassifyResponse;

    aiLogger.info(
      `[desktop/AI/classify] 分类完成: items=${parsed.classifications.length}`,
    );

    return { data: parsed };
  } catch (error) {
    aiLogger.error(
      `[desktop/AI/classify] 分类失败: ${String(error)}`,
    );

    return {
      data: {
        summary: '抱歉，文件分类服务暂时不可用，请稍后重试',
        classifications: [],
        categoryTree: {},
      },
    };
  }
}
