import { Dispatch } from 'react';
import { SystemFile, SystemFileKeys } from '../../consts/fileType';
import { AnyAction } from 'redux';
import { TerminalType } from '../../providers/userTerminalConfig';

type SystemContextmenuHandOutAction = {
  dispatch: Dispatch<AnyAction>;
  systemType: SystemFile;
  addTerminal: (data: TerminalType) => void;
};

function openTerminal(props: SystemContextmenuHandOutAction) {
  const { systemType, dispatch, addTerminal } = props;
  dispatch({ type: 'TERMINAL', payload: 'mxmz' });

  const name = systemType.path.replaceAll('/', '\\');

  addTerminal({
    projectName: name.slice(name.lastIndexOf('\\') + 1),
    projectPath: systemType.path,
  });
}

function openVideo(props: SystemContextmenuHandOutAction) {
  const { systemType, dispatch } = props;

  const nameStr = systemType.path.replaceAll('/', '\\');
  const name = nameStr.slice(nameStr.lastIndexOf('\\') + 1);
  dispatch({
    type: 'PLAYERS',
    payload: 'full',
    params: {
      name,
      videoPath: systemType.path,
    },
  });
}

function openImageAndVideo(props: SystemContextmenuHandOutAction) {
  const { systemType, dispatch } = props;

  const nameStr = systemType.path.replaceAll('/', '\\');
  const name = nameStr.slice(nameStr.lastIndexOf('\\') + 1);
  dispatch({
    type: 'IMAGE_AND_VIDEO',
    payload: 'full',
    params: {
      name,
      filePath: systemType.path,
    },
  });
}

/**
 * 打开文档文件到记事本
 */
function openDocument(props: SystemContextmenuHandOutAction) {
  const { systemType, dispatch } = props;

  dispatch({
    type: 'NOTEPAD',
    payload: 'full',
    params: {
      filePath: systemType.path,
    },
  });
}

export function systemContextmenuHandOut(
  props: SystemContextmenuHandOutAction
) {
  const { systemType } = props;

  const handoutFunc = {
    [SystemFileKeys.Terminal]: openTerminal,
    [SystemFileKeys.Video]: openVideo,
    [SystemFileKeys.ImageAndVideo]: openImageAndVideo,
    [SystemFileKeys.Document]: openDocument,
  };

  const func = handoutFunc[systemType.type as keyof typeof handoutFunc];

  if (func) {
    func?.(props);
  }
}
