import { useCallback } from 'react';
import { ContextMenuActionType, ContextMenuPayloadType } from '.';
import {
  useContextMenuOpenCmd,
  useContextMenuOpenExplorer,
  useContextMenuOpenIdea,
  useContextMenuOpenPowerShell,
  useContextMenuOpenVscode,
} from '../../apis/contextMenu/basicsOrder';
import { TerminalMenuActionType } from '../../consts/contextMenu/terminal';
import { useProjectControl } from '../../features/project/apis/control';
import { useMessage } from '../useMessage';
import { useDispatch } from 'react-redux';
import { ProjectTabKeys } from '../../features/project/consts/tab';
import { OperateFloorTabKeys } from '../../features/project/pages/OperatingFloorPage/components/OperateFloorCard/consts/tab';
import { useOpenProjectOrder } from '../../apis/contextMenu/project';
import { copyText } from '../../utils/copy';
import { useProjectTop } from '../../features/project/apis/project';
import { SwitchStatus } from '../../consts/request';
import {
  useProjectOpenCursor,
  useProjectOpenTrae,
} from '../../apis/basicsOrder';

type TerminalContextMenuProps = [
  {
    onTerminalContextMenuChange: (
      data: ContextMenuActionType,
    ) => Promise<boolean>;
  },
];

type ActionFuncType = {
  projectId?: ContextMenuPayloadType;
  order?: string;
  title?: string;
  params: {
    pid: string;
  };
};

export const useTerminalContextMenu = (): TerminalContextMenuProps => {
  const dispatch = useDispatch();
  const { info } = useMessage();
  const [, getControl] = useProjectControl(true);
  const [, openOrder] = useOpenProjectOrder();
  const [, openCmd] = useContextMenuOpenCmd();
  const [, openExplorer] = useContextMenuOpenExplorer();
  const [, openPowerShell] = useContextMenuOpenPowerShell();
  const [, openVscode] = useContextMenuOpenVscode();
  const [, openIdea] = useContextMenuOpenIdea();
  const [, editProjectTop] = useProjectTop();
  const [, openTrae] = useProjectOpenTrae();
  const [, openCursor] = useProjectOpenCursor();

  const handleOpenCmd = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openCmd({
        data: {
          projectId: +projectId,
        },
      });
    },
    [openCmd],
  );

  const handleOpenTrae = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openTrae({
        data: {
          projectId: +projectId,
          projectLocalPath: '',
        },
      });
    },
    [openTrae],
  );

  const handleOpenCursor = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openCursor({
        data: {
          projectId: +projectId,
          projectLocalPath: '',
        },
      });
    },
    [openCursor],
  );

  const handleOpenExplorer = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openExplorer({
        data: {
          projectId: +projectId,
        },
      });
    },
    [openExplorer],
  );

  const handleOpenPowerShell = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openPowerShell({
        data: {
          projectId: +projectId,
        },
      });
    },
    [openPowerShell],
  );

  const handleOpenVscode = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      openVscode({
        data: {
          projectId: +projectId,
        },
      });
    },
    [openVscode],
  );

  const handleOpenIdea = useCallback(
    async ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      const { data: control } = await getControl();

      if (control.ideaPath) {
        openIdea({
          data: {
            projectId: +projectId,
          },
        });
        return;
      }
      info('暂未配置IDEA安装路径,请前往项目管理中配置');
    },
    [getControl, info, openIdea],
  );

  const handleOpenProject = useCallback(
    ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }
      dispatch({
        payload: 'mxmz',
        size: 'full',
        type: 'PROJECT',
        params: {
          projectTabKey: ProjectTabKeys.OperatingFloor,
          operateFloorTabKey: OperateFloorTabKeys.ProjectInfo,
          params: { projectId },
        },
      });

      return 'none';
    },
    [dispatch],
  );

  const handleOpenCustomOrder = useCallback(
    ({ projectId, order, title }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }

      if (projectId && order) {
        openOrder({
          data: {
            projectId: +projectId,
            order,
            title,
          },
        });
      }
    },
    [openOrder],
  );

  const handleOpenOrder = useCallback(
    ({ projectId, order, title }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }

      if (projectId && order) {
        openOrder({
          data: {
            projectId: +projectId,
            order,
            title,
          },
        });
      }
    },
    [openOrder],
  );

  const handleOpenInsideTerminal = useCallback(
    ({ projectId }: ActionFuncType) => {
      if (typeof projectId !== 'string') {
        return;
      }

      if (projectId) {
        openOrder({
          data: {
            projectId: +projectId,
          },
        });
      }
    },
    [openOrder],
  );

  const handleSelectCopy = useCallback(({ params }: ActionFuncType) => {
    if (params && params.pid && window.terminalHandle?.[params.pid]) {
      const actions = window.terminalHandle?.[params.pid];
      const text = actions.terminalCopy?.();

      if (text) copyText(text);
    }
  }, []);

  const handlePasteTerminal = useCallback(({ params }: ActionFuncType) => {
    if (params && params.pid && window.terminalHandle?.[params.pid as string]) {
      const actions = window.terminalHandle?.[params.pid as string];
      const str = window.electron?.clipboard.getLatestText();
      if (str) {
        actions.terminalPaste?.(str.replace(/^'|'$/g, ''));
      }
    }
  }, []);

  const handleProjectTop = useCallback(
    ({ projectId, params }: ActionFuncType) => {
      if (projectId !== undefined && params !== undefined) {
        editProjectTop({
          data: {
            id: +projectId,
            isTop: params as unknown as SwitchStatus,
          },
        });
      }
    },
    [editProjectTop],
  );

  const handleTerminalContextMenuChange = useCallback(
    async (data: ContextMenuActionType): Promise<boolean> => {
      const type = data.type as TerminalMenuActionType;

      const payload = data.payload;

      const order = data.order;

      const title = data.title;

      const typeFunc = {
        [TerminalMenuActionType.OpenCmd]: handleOpenCmd,
        [TerminalMenuActionType.OpenExplorer]: handleOpenExplorer,
        [TerminalMenuActionType.OpenPowerShell]: handleOpenPowerShell,
        [TerminalMenuActionType.OpenProject]: handleOpenProject,
        [TerminalMenuActionType.OpenVscode]: handleOpenVscode,
        [TerminalMenuActionType.OpenIdea]: handleOpenIdea,
        [TerminalMenuActionType.OpenCustomOrder]: handleOpenCustomOrder,
        [TerminalMenuActionType.OpenOrder]: handleOpenOrder,
        [TerminalMenuActionType.OpenInsideTerminal]: handleOpenInsideTerminal,
        [TerminalMenuActionType.CopyTerminalSelectText]: handleSelectCopy,
        [TerminalMenuActionType.PasteTerminalText]: handlePasteTerminal,
        [TerminalMenuActionType.ProjectTop]: handleProjectTop,
        [TerminalMenuActionType.OpenTrae]: handleOpenTrae,
        [TerminalMenuActionType.OpenCursor]: handleOpenCursor,
      };
      const func = typeFunc[type];

      if (func) {
        await func({
          projectId: payload,
          order,
          title,
          params: data.params,
        } as ActionFuncType);

        return true;
      }

      return false;
    },
    [
      handleOpenCmd,
      handleOpenCursor,
      handleOpenCustomOrder,
      handleOpenExplorer,
      handleOpenIdea,
      handleOpenInsideTerminal,
      handleOpenOrder,
      handleOpenPowerShell,
      handleOpenProject,
      handleOpenTrae,
      handleOpenVscode,
      handlePasteTerminal,
      handleProjectTop,
      handleSelectCopy,
    ],
  );

  return [
    {
      onTerminalContextMenuChange: handleTerminalContextMenuChange,
    },
  ];
};
