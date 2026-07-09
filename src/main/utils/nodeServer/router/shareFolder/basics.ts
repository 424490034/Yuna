import { NodeIPCServerUrl } from '../../consts/router';
import ShareFolderAddFunc from '../../server/shareFolder/taskList/create';
import ShareFolderDelFunc from '../../server/shareFolder/taskList/del';
import ShareFolderQueryFunc from '../../server/shareFolder/taskList/query';
import ShareFolderUpdateFunc from '../../server/shareFolder/taskList/edit';
import ShareFolderInfoFunc from '../../server/shareFolder/taskList/info';
import ShareFolderUpdateStatusFunc from '../../server/shareFolder/taskList/status';
import ShareFolderStartAllTaskFunc from '../../server/shareFolder/taskList/startAllTask';
import ShareFolderStopAllTaskFunc from '../../server/shareFolder/taskList/stopAllTask';
import ShareFolderClearAllTaskFunc from '../../server/shareFolder/taskList/clearAll';
import ShareFolderEditAutoStartStatusFunc from '../../server/shareFolder/taskList/autoStartStatus';
import ShareFolderEditFolderListenStatusFunc from '../../server/shareFolder/taskList/openFolderListenStatus';
import ShareFolderEditExtendJsonFunc from '../../server/shareFolder/taskList/editExtendJson';

export default {
  [NodeIPCServerUrl.ShareFolderAdd]: ShareFolderAddFunc,
  [NodeIPCServerUrl.ShareFolderDel]: ShareFolderDelFunc,
  [NodeIPCServerUrl.ShareFolderList]: ShareFolderQueryFunc,
  [NodeIPCServerUrl.ShareFolderEdit]: ShareFolderUpdateFunc,
  [NodeIPCServerUrl.ShareFolderInfo]: ShareFolderInfoFunc,
  [NodeIPCServerUrl.ShareFolderEditStatus]: ShareFolderUpdateStatusFunc,
  [NodeIPCServerUrl.ShareFolderStartAllTask]: ShareFolderStartAllTaskFunc,
  [NodeIPCServerUrl.ShareFolderStopAllTask]: ShareFolderStopAllTaskFunc,
  [NodeIPCServerUrl.ShareFolderClearAllTask]: ShareFolderClearAllTaskFunc,
  [NodeIPCServerUrl.ShareFolderEditAutoStartStatus]:
    ShareFolderEditAutoStartStatusFunc,
  [NodeIPCServerUrl.ShareFolderEditFolderListenStatus]:
    ShareFolderEditFolderListenStatusFunc,
  [NodeIPCServerUrl.ShareFolderEditExtendJsonStatus]:
    ShareFolderEditExtendJsonFunc,
};
