import { ProjectControlModel } from '../../../store/project/control';

export default async function () {
  const control = ProjectControlModel.query();

  return control;
}
