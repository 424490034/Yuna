import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';

export type DelProjectRequest = {
  id: number;
};

type DelProjectProps = LogicFuncProps<void, DelProjectRequest>;

export default async function (requestData: DelProjectProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  // info 相关埋点删除
  await ProjectEventTrack.removeProjectTrack(id);

  // info 数据删除
  await BasicsProject.remove(id);

  return 'success';
}
