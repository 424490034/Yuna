import { LogicFuncProps } from '../../../router';
import type { PersonalityPreset } from '../../../types/ai/aikkTypes';
import type { PersonalityTemplate } from './constants/personalityTemplates';
import { getPersonalityTemplate } from './constants/personalityTemplates';

export type PersonalityTemplateRequest = {
  preset: PersonalityPreset;
};

type PersonalityTemplateProps = LogicFuncProps<
  PersonalityTemplate,
  PersonalityTemplateRequest
>;

/** 获取性格预设模板详情 */
export default async function (requestData: PersonalityTemplateProps) {
  const {
    requestBody: { body },
  } = requestData;

  return getPersonalityTemplate(body.preset);
}
