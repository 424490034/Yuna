import { ProjectTypeKeys } from '../../../../../../renderer/src/consts/projectType/projectType';
import { Header } from '../../../../../../renderer/src/consts/request';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { PageTypeProps } from '../../../types';
import { ProjectModel } from '../../../types/project/basicsTypes';
import { projectBasicsInfoGet } from '../../../utils/project';
import { REQData } from '../../desktopWallpaper/list/query';

export type QueryProjectListResponse = PageTypeProps & {
  list: ProjectModel[];
  total: number;
};

export type QueryProjectListRequest = PageTypeProps & {
  name?: string;
};

type QueryProjectListProps = LogicFuncProps<
  QueryProjectListResponse,
  PageTypeProps
>;

export default async function (requestData: QueryProjectListProps) {
  const {
    requestBody: { body },
    responseBody,
  } = requestData;

  const page =
    body.page || (responseBody as unknown as REQData).req.headers[Header.Page];

  const pageSize =
    body.pageSize ||
    (responseBody as unknown as REQData).req.headers[Header.Size];

  const { list, ...rest } = await BasicsProject.query({
    ...body,
    page,
    pageSize,
  });

  const newList = await Promise.all(
    list.map(async (item) => {
      if (item.projectType === ProjectTypeKeys.Web) {
        const { gitBranchList, packageScripts } = await projectBasicsInfoGet(
          item.projectLocalPath,
        );

        const configOrderNum = item.customOrders?.length || 0;

        const projectOrderNum = Object.keys(
          packageScripts?.scripts || {},
        ).length;

        const startTrackNum = (
          await ProjectEventTrack.queryProjectStat(item.id)
        ).orderRunNum;

        return {
          ...item,
          gitBranchList,
          packageScripts,
          configOrderNum,
          projectOrderNum,
          startTrackNum,
        };
      }
      return {
        ...item,
      };
    }),
  );

  return {
    ...rest,
    list: newList,
  };
}
