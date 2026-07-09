import { NodeIPCServerUrl } from '../../consts/router';
import recorderFullOpen from '../../server/recorderFull/open';
import recorderFullClose from '../../server/recorderFull/close';
import recorderFullShow from '../../server/recorderFull/show';
import recorderFullHide from '../../server/recorderFull/hide';
import recorderFullDownloadVideo from '../../server/recorderFull/downloadVideo';
import recorderFullGetDesktopSource from '../../server/recorderFull/getDesktopCapturerSource';

export const RecorderFullRouter = {
  [NodeIPCServerUrl.RecorderFullOpen]: recorderFullOpen,
  [NodeIPCServerUrl.RecorderFullClose]: recorderFullClose,
  [NodeIPCServerUrl.RecorderFullShow]: recorderFullShow,
  [NodeIPCServerUrl.RecorderFullHide]: recorderFullHide,
  [NodeIPCServerUrl.RecorderFullDownloadVideo]: recorderFullDownloadVideo,
  [NodeIPCServerUrl.RecorderFullGetDesktopSource]: recorderFullGetDesktopSource,
};
