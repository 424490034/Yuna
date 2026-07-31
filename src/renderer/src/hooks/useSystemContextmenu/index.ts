import { useCallback, useRef } from 'react';
import { IpcMainKey } from '../../../../main/consts';
import { SystemFile } from '../../consts/fileType';
import { useDispatch } from 'react-redux';
import { systemContextmenuHandOut } from '../../utils/systemContextmenu';
import { useUserTerminalConfigContext } from '../../providers/userTerminalConfig';

type ContextMenuRef = {
  [name: string]: string;
};

type SystemContextmenuReturn = [
  {
    dataRef?: ContextMenuRef;
  },
  {
    onRegisterSystemOpenFile: () => void;
  }
];

export const useSystemContextmenu = (): SystemContextmenuReturn => {
  const dispatch = useDispatch();

  const { nodeAddTerminal } = useUserTerminalConfigContext();

  const contextMenuRef = useRef<ContextMenuRef>(undefined);

  const handleRegisterSystemOpenFile = useCallback(() => {
    // setTimeout(() => {
    //   systemContextmenuHandOut({
    //     systemType: {
    //       type: SystemFileKeys.ImageAndVideo,
    //       path: 'D:\\mp4\\壁纸',
    //       isHave: true,
    //     },
    //     dispatch,
    //     addTerminal: nodeAddTerminal,
    //   });
    // }, 5000);

    window.electron?.ipcRenderer.on(IpcMainKey.FileOpened, (arg) => {
      const systemType = (arg as unknown[])?.[0] as SystemFile;
      const argv = (arg as unknown[])?.[1];
      // eslint-disable-next-line no-console
      console.log('通过右键菜单打开>>>>', systemType, argv);

      systemContextmenuHandOut({
        systemType,
        dispatch,
        addTerminal: nodeAddTerminal,
      });
    });
  }, [nodeAddTerminal, dispatch]);

  return [
    { dataRef: contextMenuRef.current },
    { onRegisterSystemOpenFile: handleRegisterSystemOpenFile },
  ];
};
