import { NodeIPCServerUrl } from '../../consts/router';
import DesktopAIChatFunc from '../../server/desktop/ai/chat';
import DesktopAISkillsFunc from '../../server/desktop/ai/skills';
import DesktopAIOrganizeFunc from '../../server/desktop/ai/organize';
import DesktopAIClassifyFunc from '../../server/desktop/ai/classify';
import DesktopAIWallpaperSuggestFunc from '../../server/desktop/ai/wallpaperSuggest';

export default {
  [NodeIPCServerUrl.DesktopAIChat]: DesktopAIChatFunc,
  [NodeIPCServerUrl.DesktopAISkills]: DesktopAISkillsFunc,
  [NodeIPCServerUrl.DesktopAIOrganize]: DesktopAIOrganizeFunc,
  [NodeIPCServerUrl.DesktopAIClassify]: DesktopAIClassifyFunc,
  [NodeIPCServerUrl.DesktopAIWallpaperSuggest]: DesktopAIWallpaperSuggestFunc,
};
