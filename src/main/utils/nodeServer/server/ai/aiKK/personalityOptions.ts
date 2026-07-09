import { LogicFuncProps } from '../../../router';
import { getPersonalityOptions } from './constants/personalityTemplates';
import type { PersonalityPreset } from '../../../types/ai/aikkTypes';

export interface PersonalityOption {
  value: PersonalityPreset;
  label: string;
  description: string;
}

type PersonalityOptionsProps = LogicFuncProps<PersonalityOption[], void>;

/** 获取性格预设选项列表 */
export default async function (_requestData: PersonalityOptionsProps) {
  return getPersonalityOptions();
}
