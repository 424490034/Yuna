import { OpenClawControlModel } from '../../../store/ai/openclawControl';

// info OpenClaw 配置查询
export default async function () {
  const control = await OpenClawControlModel.query();

  return control;
}
