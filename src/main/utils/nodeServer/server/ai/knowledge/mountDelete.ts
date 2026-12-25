// info 知识库挂载删除接口
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import { deleteKnowledgeMount } from '../../../../aiRuntime/ide/knowledge/knowledgeMountService';

// info 请求参数
type Req = { id?: string };
// info 响应
type Resp = Record<string, never>;

/**
 * 按 ID 删除挂载
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  try {
    await deleteKnowledgeMount(typeof body.id === 'string' ? body.id : '');
    return {};
  } catch (error) {
    throw createError('INVALID_INPUT', error instanceof Error ? error.message : String(error), {
      statusCode: 400,
    });
  }
}
