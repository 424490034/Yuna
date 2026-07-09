import { openDesktopLnk } from '../../../../desktopLnk';
import { LogicFuncProps } from '../../../router';

export type OpenDeskAppRequest = {
  lnkPath: string;
  args?: string;
};

type OpenDeskAppProps = LogicFuncProps<void, OpenDeskAppRequest>;

export default async function (requestData: OpenDeskAppProps) {
  const {
    requestBody: {
      body: { lnkPath, args },
    },
  } = requestData;

  if (lnkPath) {
    await openDesktopLnk(lnkPath, args);
    return 'success';
  }

  throw '应用路径未传入';
}
