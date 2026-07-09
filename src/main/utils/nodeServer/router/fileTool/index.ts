import { NodeIPCServerUrl } from '../../consts/router';
import FileToolFileScanFunc from '../../server/fileTool/fileScan';
import FileToolFolderVerifyFunc from '../../server/fileTool/folderVerify';
import FileToolImageFormatFunc from '../../server/fileTool/imageFormat';
import FileToolImageCompressFunc from '../../server/fileTool/imageCompress';
import FileToolVideoInfoTakeFunc from '../../server/fileTool/videoInfoTake';
import FileToolBatchVideoInfoTakeFunc from '../../server/fileTool/batchVideoInfoTake';

export default {
  // info 系统工具模块
  [NodeIPCServerUrl.FileToolFileScan]: FileToolFileScanFunc,
  [NodeIPCServerUrl.FileToolFolderVerify]: FileToolFolderVerifyFunc,
  [NodeIPCServerUrl.FileToolImageFormat]: FileToolImageFormatFunc,
  [NodeIPCServerUrl.FileToolImageCompress]: FileToolImageCompressFunc,
  [NodeIPCServerUrl.FileToolVideoInfoTake]: FileToolVideoInfoTakeFunc,
  [NodeIPCServerUrl.FileToolBatchVideoInfoTake]: FileToolBatchVideoInfoTakeFunc,
};
