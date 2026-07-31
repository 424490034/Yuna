// info 异步加载引用对话 transcript — 当用户选择 @ 引用对话后，加载对话内容预览
import { NodeIPCServerUrl } from '../../../../../../../consts/request';
import { axiosInstance } from '../../../../../../../../setupAxios';

// info 加载对话 transcript 结果
export interface TranscriptResult {
  // info 对话 ID
  conversationId: string;
  // info 对话标题
  title: string;
  // info 对话摘要（最近几轮对话的文本拼接）
  preview: string;
  // info 消息总数
  messageCount: number;
}

// info 后端返回的消息格式
interface AISessionMessage {
  id: string;
  role: string;
  content: string;
  createdAt: number;
  status: string;
  parentId: string | null;
  siblingsGroupId: string | null;
  modelId: string | null;
}

// info 加载引用对话的 transcript 内容
// info 返回对话摘要，失败时返回 null
export async function fetchTranscript(
  conversationId: string,
  featureType: string,
): Promise<TranscriptResult | null> {
  try {
    const response = await axiosInstance.post<{
      data: {
        meta: { title?: string } | null;
        messages: AISessionMessage[] | null;
      };
    }>(NodeIPCServerUrl.AISessionsGet, {
      featureType,
      conversationId,
    });

    const { meta, messages } = response.data?.data ?? {};
    if (!messages || messages.length === 0) return null;

    // info 提取最近 5 轮对话（10 条消息），构建预览文本
    const recentMessages = messages.slice(-10);
    const previewLines = recentMessages.map((m) => {
      const roleLabel = m.role === 'user' ? '用户' : 'AI';
      const contentPreview = (m.content ?? '').slice(0, 100);
      return `${roleLabel}: ${contentPreview}${(m.content ?? '').length > 100 ? '...' : ''}`;
    });

    return {
      conversationId,
      title: meta?.title ?? conversationId,
      preview: previewLines.join('\n'),
      messageCount: messages.length,
    };
  } catch {
    // info 加载失败不影响 token 插入
    return null;
  }
}