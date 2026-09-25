// info 项目管理全局配置相关接口地址
import ProjectControlQueryFunc from '../../server/project/control/query';
import ProjectControlEditFunc from '../../server/project/control/edit';

// info 项目管理相关接口地址
import ProjectNewBasicsInfoGetFunc from '../../server//project/newBasicsInfo/stat/info';
import CreateProjectFunc from '../../server/project/newBasicsInfo/create';
import EditProjectFunc from '../../server/project/newBasicsInfo/edit';
import ProjectTopFunc from '../../server/project/newBasicsInfo/top';
import DelProjectFunc from '../../server/project/newBasicsInfo/del';
import BasicsProjectStatFunc from '../../server/project/statistics/stat';
import ProjectLocalBasicsInfoGetFunc from '../../server/project/newBasicsInfo/stat/localInfo';
import ProjectListFunc from '../../server/project/newBasicsInfo/query';
import CleanInvalidProjectFunc from '../../server/project/newBasicsInfo/cleanInvalid';
import QueryProjectOrderOptionsFunc from '../../server/project/newBasicsInfo/queryOrderOptions';
import QueryProjectPackageFunc from '../../server/project/newBasicsInfo/queryPackage';
import EditProjectQuickStartConfigFunc from '../../server/project/newBasicsInfo/editQuickStartConfig';
import ProjectDetailFunc from '../../server/project/newBasicsInfo/detail';

// info 项目集相关接口逻辑
import ProjectGroupCreateFunc from '../../server/project/projectGroup/create';
import ProjectGroupQueryFunc from '../../server/project/projectGroup/query';
import ProjectGroupDetailFunc from '../../server/project/projectGroup/detail';
import ProjectGroupEditFunc from '../../server/project/projectGroup/edit';
import ProjectGroupDelFunc from '../../server/project/projectGroup/del';
import ProjectGroupTopFunc from '../../server/project/projectGroup/top';

// info 项目管理相关git接口地址
import ProjectGitCommitDiff from '../../server/project/newBasicsInfo/git/commitDiffQuery';
import ProjectGitBasicsQuery from '../../server/project/newBasicsInfo/git/basicsQuery';
import ProjectGitFileQuery from '../../server/project/newBasicsInfo/git/fileQuery';
import ProjectGitCommitQuery from '../../server/project/newBasicsInfo/git/commitsQuery';
import ProjectGitFileCodeQueryFunc from '../../server/project/newBasicsInfo/git/codeQuery';
import ProjectGitCommitsStatFunc from '../../server/project/newBasicsInfo/git/commitsStat';

// info 项目内置指令相关接口逻辑
import OpenCmdFunc from '../../server/project/basicsOrder/openCmd';
import OpenExplorerFunc from '../../server/project/basicsOrder/openExplorer';
import OpenPowerShellFunc from '../../server/project/basicsOrder/openPowerShell';
import OpenVscodeFunc from '../../server/project/basicsOrder/openVscode';
import OpenCursorFunc from '../../server/project/basicsOrder/openCursor';
import OpenTraeFunc from '../../server/project/basicsOrder/openTrae';
import OpenWeChatFunc from '../../server/project/basicsOrder/openWeChats';
import OpenIdeaFunc from '../../server/project/basicsOrder/openIdea';
import OpenAndroidStudioFunc from '../../server/project/basicsOrder/openAndroidStudio';
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  // info 项目管理全局配置相关接口地址
  [NodeIPCServerUrl.ProjectControlQuery]: ProjectControlQueryFunc,
  [NodeIPCServerUrl.ProjectControlEdit]: ProjectControlEditFunc,

  // info 项目管理相关处理逻辑
  [NodeIPCServerUrl.ProjectNewBasicsInfoGet]: ProjectNewBasicsInfoGetFunc,
  [NodeIPCServerUrl.CreateProject]: CreateProjectFunc,
  [NodeIPCServerUrl.ProjectDetail]: ProjectDetailFunc,
  [NodeIPCServerUrl.EditProject]: EditProjectFunc,
  [NodeIPCServerUrl.ProjectTop]: ProjectTopFunc,
  [NodeIPCServerUrl.DelProject]: DelProjectFunc,
  [NodeIPCServerUrl.BasicsProjectStat]: BasicsProjectStatFunc,
  [NodeIPCServerUrl.ProjectLocalBasicsInfoGet]: ProjectLocalBasicsInfoGetFunc,
  [NodeIPCServerUrl.ProjectList]: ProjectListFunc,
  [NodeIPCServerUrl.CleanInvalidProject]: CleanInvalidProjectFunc,
  [NodeIPCServerUrl.ProjectOrderOptions]: QueryProjectOrderOptionsFunc,
  [NodeIPCServerUrl.ProjectPackage]: QueryProjectPackageFunc,
  [NodeIPCServerUrl.EditProjectQuickStartConfig]:
    EditProjectQuickStartConfigFunc,
  // info 项目集相关处理逻辑
  [NodeIPCServerUrl.ProjectGroupCreate]: ProjectGroupCreateFunc,
  [NodeIPCServerUrl.ProjectGroupQuery]: ProjectGroupQueryFunc,
  [NodeIPCServerUrl.ProjectGroupDetail]: ProjectGroupDetailFunc,
  [NodeIPCServerUrl.ProjectGroupEdit]: ProjectGroupEditFunc,
  [NodeIPCServerUrl.ProjectGroupDel]: ProjectGroupDelFunc,
  [NodeIPCServerUrl.ProjectGroupTop]: ProjectGroupTopFunc,
  // info 项目管理相关git接口地址
  [NodeIPCServerUrl.ProjectGitCommitDiffQuery]: ProjectGitCommitDiff,
  [NodeIPCServerUrl.ProjectGitBasicsQuery]: ProjectGitBasicsQuery,
  [NodeIPCServerUrl.ProjectGitFileQuery]: ProjectGitFileQuery,
  [NodeIPCServerUrl.ProjectGitCommitsQuery]: ProjectGitCommitQuery,
  [NodeIPCServerUrl.ProjectGitFileCodeQuery]: ProjectGitFileCodeQueryFunc,
  [NodeIPCServerUrl.ProjectGitCommitsStat]: ProjectGitCommitsStatFunc,

  // info 项目内置指令相关接口逻辑
  [NodeIPCServerUrl.ProjectOpenCmd]: OpenCmdFunc,
  [NodeIPCServerUrl.ProjectOpenExplorer]: OpenExplorerFunc,
  [NodeIPCServerUrl.ProjectOpenPowerShell]: OpenPowerShellFunc,
  [NodeIPCServerUrl.ProjectOpenVscode]: OpenVscodeFunc,
  [NodeIPCServerUrl.ProjectOpenTrae]: OpenTraeFunc,
  [NodeIPCServerUrl.ProjectOpenCursor]: OpenCursorFunc,
  [NodeIPCServerUrl.ProjectOpenWeChat]: OpenWeChatFunc,
  [NodeIPCServerUrl.ProjectOpenIdea]: OpenIdeaFunc,
  // info 系统右键菜单 - 桌面调用功能模块
  [NodeIPCServerUrl.ProjectOpenAndroidStudio]: OpenAndroidStudioFunc,
};
