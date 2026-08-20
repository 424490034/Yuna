// info 系统右键菜单 - 功能模块
import ContextMenuOpenCmdFunc from '../../server/contextMenu/basicsOrder/openCmd';
import ContextMenuOpenExplorerFunc from '../../server/contextMenu/basicsOrder/openExplorer';
import ContextMenuOpenPowerShellFunc from '../../server/contextMenu/basicsOrder/openPowerShell';
import ContextMenuOpenCodeCliFunc from '../../server/contextMenu/basicsOrder/openCodeCli';
import ContextMenuOpenVscodeFunc from '../../server/contextMenu/basicsOrder/openVscode';
import ContextMenuOpenWeChatFunc from '../../server/contextMenu/basicsOrder/openWeChats';
import ContextMenuOpenIdeaFunc from '../../server/contextMenu/basicsOrder/openIdea';
import ContextMenuOpenAndroidStudioFunc from '../../server/contextMenu/basicsOrder/openAndroidStudio';
import ContextMenuQueryOrderOptionsFunc from '../../server/contextMenu/project/queryOrderOptions';
import ContextMenuOpenProjectOrderFunc from '../../server/contextMenu/project/openProjectOrder';
// info 系统右键菜单 - 桌面调用功能模块
import ContextMenuOpenDeskAppFunc from '../../server/contextMenu/desktopApp/open';
import ContextMenuOpenDeskAppExplorerFunc from '../../server/contextMenu/desktopApp/openExplorer';
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  // info 系统右键菜单 - 功能模块
  [NodeIPCServerUrl.ContextMenuOpenCmd]: ContextMenuOpenCmdFunc,
  [NodeIPCServerUrl.ContextMenuOpenExplorer]: ContextMenuOpenExplorerFunc,
  [NodeIPCServerUrl.ContextMenuOpenPowerShell]: ContextMenuOpenPowerShellFunc,
  [NodeIPCServerUrl.ContextMenuOpenCodeCli]: ContextMenuOpenCodeCliFunc,
  [NodeIPCServerUrl.ContextMenuOpenVscode]: ContextMenuOpenVscodeFunc,
  [NodeIPCServerUrl.ContextMenuOpenWeChat]: ContextMenuOpenWeChatFunc,
  [NodeIPCServerUrl.ContextMenuOpenIdea]: ContextMenuOpenIdeaFunc,
  [NodeIPCServerUrl.ContextMenuOpenAndroidStudio]:
    ContextMenuOpenAndroidStudioFunc,
  [NodeIPCServerUrl.ContextMenuQueryProjectOrderOptions]:
    ContextMenuQueryOrderOptionsFunc,
  [NodeIPCServerUrl.ContextMenuOpenProjectOrder]:
    ContextMenuOpenProjectOrderFunc,
  [NodeIPCServerUrl.ContextMenuOpenDesktopApp]: ContextMenuOpenDeskAppFunc,
  [NodeIPCServerUrl.ContextMenuOpenDesktopExplorer]:
    ContextMenuOpenDeskAppExplorerFunc,
};
