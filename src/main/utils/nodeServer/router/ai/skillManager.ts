// info Skills 安装器路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  skillManagerListHandler,
  skillManagerSetInheritHandler,
  skillManagerSetSkillEnabledHandler,
  skillManagerInstallHandler,
  skillManagerUninstallHandler,
  skillManagerListFilesHandler,
  skillManagerReadFileHandler,
  skillManagerCheckUpdateHandler,
  skillManagerToggleHandler,
  skillManagerRefreshHashHandler,
  skillManagerDiscoverSystemHandler,
  skillManagerImportSystemHandler,
} from '../../server/ai/skillManager';
import { skillManagerSearchHandler } from '../../server/ai/skillManagerSearch';
import { skillManagerDetailHandler } from '../../server/ai/skillManagerDetail';

export default {
  [NodeIPCServerUrl.SkillManagerList]: skillManagerListHandler,
  [NodeIPCServerUrl.SkillManagerSetInherit]: skillManagerSetInheritHandler,
  [NodeIPCServerUrl.SkillManagerSetSkillEnabled]: skillManagerSetSkillEnabledHandler,
  [NodeIPCServerUrl.SkillManagerInstall]: skillManagerInstallHandler,
  [NodeIPCServerUrl.SkillManagerUninstall]: skillManagerUninstallHandler,
  [NodeIPCServerUrl.SkillManagerListFiles]: skillManagerListFilesHandler,
  [NodeIPCServerUrl.SkillManagerReadFile]: skillManagerReadFileHandler,
  [NodeIPCServerUrl.SkillManagerCheckUpdate]: skillManagerCheckUpdateHandler,
  [NodeIPCServerUrl.SkillManagerToggle]: skillManagerToggleHandler,
  [NodeIPCServerUrl.SkillManagerRefreshHash]: skillManagerRefreshHashHandler,
  [NodeIPCServerUrl.SkillManagerSearch]: skillManagerSearchHandler,
  [NodeIPCServerUrl.SkillManagerDetail]: skillManagerDetailHandler,
  [NodeIPCServerUrl.SkillManagerDiscoverSystem]: skillManagerDiscoverSystemHandler,
  [NodeIPCServerUrl.SkillManagerImportSystem]: skillManagerImportSystemHandler,
};
