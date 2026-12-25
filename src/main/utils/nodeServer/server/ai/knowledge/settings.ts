// info 知识库召回/回写设置读取与更新接口（平铺 knowledge.* 键）
import { LogicFuncProps } from '../../../router';
import { createError } from '../../../../ai/errors/errors';
import {
  persistKnowledgeSettingsPatch,
  readKnowledgeSettingsView,
  type KnowledgeSettingsPatchInput,
  type KnowledgeSettingsView,
} from '../../../../aiRuntime/ide/knowledge/knowledgeSettingsReader';

// info 请求参数：settings 缺省时仅读取
type Req = { settings?: KnowledgeSettingsPatchInput };
// info 响应
type Resp = KnowledgeSettingsView;

/**
 * 读取或写入知识库设置（仅接受已登记字段，非法类型报 400）
 */
export default async function (props: LogicFuncProps<Resp, Req>): Promise<Resp> {
  const body = props.requestBody?.body ?? {};
  const patch = body.settings;
  if (patch === undefined) {
    return readKnowledgeSettingsView();
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw createError('INVALID_INPUT', '参数缺失或非法: settings', { statusCode: 400 });
  }
  try {
    return persistKnowledgeSettingsPatch(patch);
  } catch (error) {
    throw createError('INVALID_INPUT', error instanceof Error ? error.message : String(error), {
      statusCode: 400,
    });
  }
}
