// info 知识库挂载保存接口（新增/编辑）
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import { saveKnowledgeMount } from '../../../../aiRuntime/ide/knowledge/knowledgeMountService';
import type { AIKnowledgeMount } from '../../../types/ai/knowledgeType';
import type { KnowledgeMountDraftInput } from '../../../../aiRuntime/ide/knowledge/knowledgeMountCore';

// info 请求体：mount 为挂载草稿
type Req = { mount?: KnowledgeMountDraftInput };
// info 响应
type Resp = { mount: AIKnowledgeMount };

/**
 * 保存挂载（校验知识库存在与唯一键，失败返回 400）
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  const mount = body.mount;
  if (!mount || typeof mount !== 'object') {
    throw createError('INVALID_INPUT', '参数缺失: mount', { statusCode: 400 });
  }
  try {
    const saved = await saveKnowledgeMount(mount);
    return { mount: saved };
  } catch (error) {
    throw createError('INVALID_INPUT', error instanceof Error ? error.message : String(error), {
      statusCode: 400,
    });
  }
}
