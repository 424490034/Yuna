// info 向量模型连通性测试：调用 OpenAI 兼容的 embeddings 端点验证配置是否有效
import { LogicFuncProps } from '../../../../router';
import { VectorModelStore } from '../../../../store/ai/vectorModel';
import { aiLogger } from '../../../../../logger';

// info 测试请求参数
export type VectorModelTestRequest = {
  id: number;
  baseUrl: string;
  apiKey: string;
  modelId: string;
};

type VectorModelTestProps = LogicFuncProps<
  { success: boolean; message: string },
  VectorModelTestRequest
>;

// info 执行向量模型连通性测试
export default async function (requestData: VectorModelTestProps) {
  const {
    requestBody: {
      body: { id, baseUrl, apiKey, modelId },
    },
  } = requestData;

  try {
    // info 构造 OpenAI 兼容的 embeddings 请求
    const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
    const url = `${normalizedBaseUrl}/embeddings`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: modelId,
        input: 'ping',
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '未知错误');
      const errorMessage = `连通性测试失败 (HTTP ${response.status}): ${errorText}`;

      // info 更新测试结果为失败
      await VectorModelStore.updateTestResult(id, 'failed');

      aiLogger.warn(`[VectorModelTest] ${errorMessage}`);
      return { success: false, message: errorMessage };
    }

    const data = await response.json();
    const embeddings = data?.data?.[0]?.embedding;

    if (!embeddings || !Array.isArray(embeddings)) {
      const errorMessage = '响应格式异常：未找到 embedding 向量数据';

      await VectorModelStore.updateTestResult(id, 'failed');

      return { success: false, message: errorMessage };
    }

    // info 更新测试结果为成功
    await VectorModelStore.updateTestResult(id, 'success');

    // info 自动检测并更新向量维度
    const dimensions = embeddings.length;
    if (dimensions > 0) {
      await VectorModelStore.updateModel({ id, dimensions });
    }

    return {
      success: true,
      message: `连通性测试通过，向量维度: ${dimensions}`,
    };
  } catch (error) {
    const errorMessage = `连通性测试异常: ${String(error)}`;

    await VectorModelStore.updateTestResult(id, 'failed');

    aiLogger.error(`[VectorModelTest] ${errorMessage}`);
    return { success: false, message: errorMessage };
  }
}