import { NodeIPCServerUrl } from '../../consts/router';
import DesktopAISkillsFunc from '../../server/desktop/ai/skills';
import DesktopAIOrganizeFunc from '../../server/desktop/ai/organize';
import DesktopAIClassifyFunc from '../../server/desktop/ai/classify';
import DesktopAIWallpaperSuggestFunc from '../../server/desktop/ai/wallpaperSuggest';

export default {
  [NodeIPCServerUrl.DesktopAISkills]: DesktopAISkillsFunc,
  [NodeIPCServerUrl.DesktopAIOrganize]: DesktopAIOrganizeFunc,
  [NodeIPCServerUrl.DesktopAIClassify]: DesktopAIClassifyFunc,
  [NodeIPCServerUrl.DesktopAIWallpaperSuggest]: DesktopAIWallpaperSuggestFunc,
};
