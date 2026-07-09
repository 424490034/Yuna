import { WebProjectTypeKeys } from '../../../../../../renderer/src/consts/projectType/webProjectType';
import {
  OpenOrderCompOptions,
  OpenOrderCompType,
  OpenOrderCompTypeDict,
} from '../../../../../../renderer/src/features/project/consts/openOrderType';
import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';

export type QueryOrderOptionsRequest = {
  id: number;
  isFilter?: boolean;
};

type QueryOrderOptionsProps = LogicFuncProps<void, QueryOrderOptionsRequest>;

export default async function (requestData: QueryOrderOptionsProps) {
  const {
    requestBody: {
      body: { id, isFilter },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    // desc 默认生成逻辑需要与initProjectOrderList tray托盘同步修改
    const removeStatus = [
      detail.webProjectType !== WebProjectTypeKeys.Mini
        ? OpenOrderCompType.WeChat
        : false,
      detail.webProjectType !== WebProjectTypeKeys.App
        ? OpenOrderCompType.AndroidStudio
        : false,
    ];
    if (isFilter) {
      return OpenOrderCompOptions.filter(
        (item) => removeStatus.indexOf(item.value) === -1,
      ).map((item) => {
        return {
          label: OpenOrderCompTypeDict[item.value],
          value: item.value,
          disabled:
            (detail?.quickStartList || []).filter(
              (res: { type: OpenOrderCompType }) => res.type === item.value,
            ).length > 0,
        };
      });
    } else {
      return OpenOrderCompOptions.filter(
        (item) => removeStatus.indexOf(item.value) === -1,
      );
    }
  } else {
    throw '未查询到详细项目';
  }
}
