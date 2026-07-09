import { PackageJson } from '../../../../../../renderer/src/types';
import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { projectBasicsInfoGet } from '../../../utils/project';

export type QueryProjectPackageRequest = {
  id: number;
};

type QueryProjectPackageProps = LogicFuncProps<
  PackageJson,
  QueryProjectPackageRequest
>;

export default async function (requestData: QueryProjectPackageProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    const { packageScripts } = await projectBasicsInfoGet(
      detail.projectLocalPath,
    );

    return packageScripts;
  } else {
    throw '未查询到详细项目';
  }
}
