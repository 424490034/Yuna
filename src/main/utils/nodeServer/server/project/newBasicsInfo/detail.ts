import { PackageJson } from '../../../../../../renderer/src/types';
import { isGitRepository } from '../../../../git';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectModel } from '../../../types/project/basicsTypes';
import { getProjectPackageAndWeb } from '../../../utils/project';

export type ProjectDetailRequest = {
  id: number;
};

export type ProjectDetail = ProjectModel & {
  packageScripts?: PackageJson;
  isGit: boolean;
  stat: {
    editNum: number;
    startNum: number;
    orderRunNum: number;
  };
};

export type ProjectDetailResponse = ProjectDetail;

type ProjectDetailPackageProps = LogicFuncProps<
  ProjectDetailResponse,
  ProjectDetailRequest
>;

export default async function (
  requestData: ProjectDetailPackageProps,
): Promise<ProjectDetailResponse> {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    // info 获取项目package信息
    const packageScripts = await getProjectPackageAndWeb(detail);

    // info 通过埋点查询项目埋点相关统计
    const stat = await ProjectEventTrack.queryProjectStat(detail.id);

    // info 获取git大小
    const isGit = await isGitRepository(detail.projectLocalPath);

    return {
      ...detail,
      packageScripts,
      isGit,
      stat, // info 统计相关,
    };
  } else {
    throw '未查询到详细项目';
  }
}
