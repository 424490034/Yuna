import { TerminalMenuActionType } from '../../../../../../renderer/src/consts/contextMenu/terminal';
import { ProjectTypeKeys } from '../../../../../../renderer/src/consts/projectType/projectType';
import { MenuDef } from '../../../../../../renderer/src/reducers/menu';
import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { SwitchStatus } from '../../../types';
import { projectBasicsInfoGet } from '../../../utils/project';

export type QueryProjectOrderOptionsRequest = {
  id: number;
};

export type QueryProjectOrderOptionsResponse = MenuDef[];

type QueryOrderOptionsProps = LogicFuncProps<
  QueryProjectOrderOptionsResponse,
  QueryProjectOrderOptionsRequest
>;

const CreateTerminal = {
  name: '启动软件终端',
  icon: 'terminal',
  action: TerminalMenuActionType.OpenInsideTerminal,
};

export default async function (requestData: QueryOrderOptionsProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);
  if (detail) {
    const isTop = detail.isTop;
    if (detail.projectType === ProjectTypeKeys.Web) {
      const { packageScripts } = await projectBasicsInfoGet(
        detail.projectLocalPath,
      );

      const customList = detail.customOrders || [];

      const order = packageScripts?.scripts || {};

      const customOrderList = customList.map((item) => {
        return {
          name: item.name,
          action: TerminalMenuActionType.OpenCustomOrder,
          icon: 'order-project',
          order: item.value,
        };
      });

      const orderList = Object.keys(order).map((item) => {
        return {
          name: item || detail.projectName,
          action: TerminalMenuActionType.OpenCustomOrder,
          icon: 'order-project',
          order: `${detail.installType} run ${item}`,
        };
      });

      return [
        CreateTerminal,
        {
          type: 'hr',
        },
        customOrderList.length > 0 && {
          name: '项目自定义指令',
          icon: 'project-sort',
          opts: customOrderList,
        },
        {
          name: '项目内部指令',
          icon: 'order-project2',
          opts: orderList,
        },
        {
          name: isTop === 1 ? '取消置顶' : '项目置顶',
          icon: isTop ? 'project-no-top' : 'project-top',
          action: TerminalMenuActionType.ProjectTop,
          params: isTop === 1 ? SwitchStatus.Off : SwitchStatus.On,
        },
        {
          type: 'hr',
        },
      ].filter((item) => !!item);
    } else {
      const customList = detail.customOrders || [];

      const customOrderList = customList.map((item) => {
        return {
          name: item.name,
          action: TerminalMenuActionType.OpenCustomOrder,
          icon: 'order-project',
          order: item.value,
        };
      });

      return [
        CreateTerminal,
        {
          type: 'hr',
        },
        customOrderList.length > 0 && {
          name: '项目自定义指令',
          icon: 'project-sort',
          opts: customOrderList,
        },
        {
          type: 'hr',
        },
      ].filter((item) => !!item);
    }
  } else {
    throw '未查询到详细项目';
  }
}
