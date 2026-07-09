import { AIControlModel } from '../../../store/ai/control';

// info AI 配置查询
export default async function () {
  const control = AIControlModel.query();

  return control;
}
