import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectFilterKeys } from '../../../types';

type CreateProjectProps = LogicFuncProps<
  void,
  {
    type: ProjectFilterKeys;
  }
>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: {
      body: { type },
    },
  } = requestData;

  const data = await BasicsProject.queryBasicsStat(type);

  return data;
}
