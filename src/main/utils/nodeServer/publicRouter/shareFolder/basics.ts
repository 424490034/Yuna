import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import ShareFolderCreateAssignFolderFunc from '../../server/shareFolder/createAssignFolder';
import ShareFolderNowClipboardFunc from '../../server/shareFolder/nowClipboard';
import ShareFolderWriteInClipboardFunc from '../../server/shareFolder/writeInClipboard';
// info 共享文件夹对外路由服务函数
import ShareFolderRunningListFunc from '../../server/shareFolder/runningList';
import ShareFolderStartFunc from '../../server/shareFolder/startShareFolder';
import ShareFolderEditFunc from '../../server/shareFolder/editShareFolder';
import ShareFolderAddFunc from '../../server/shareFolder/addShareFolder';

export default {
  [PublicNodeIPCServerUrl.ShareFolderCreateAssignFolder]:
    ShareFolderCreateAssignFolderFunc,

  [PublicNodeIPCServerUrl.ShareFolderNowClipboard]: ShareFolderNowClipboardFunc,
  [PublicNodeIPCServerUrl.ShareFolderWriteInClipboard]:
    ShareFolderWriteInClipboardFunc,

  // info 获取运行中的共享文件夹列表
  [PublicNodeIPCServerUrl.ShareFolderRunningList]: ShareFolderRunningListFunc,
  // info 启动指定共享文件夹
  [PublicNodeIPCServerUrl.ShareFolderStart]: ShareFolderStartFunc,
  // info 编辑共享文件夹配置
  [PublicNodeIPCServerUrl.ShareFolderEdit]: ShareFolderEditFunc,
  // info 新增共享文件夹
  [PublicNodeIPCServerUrl.ShareFolderAdd]: ShareFolderAddFunc,
};
