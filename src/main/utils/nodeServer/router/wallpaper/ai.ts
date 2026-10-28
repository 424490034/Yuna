import { NodeIPCServerUrl } from '../../consts/router';
import WallpaperAISkillsFunc from '../../server/wallpaper/ai/skills';
import WallpaperAIRecommendFunc from '../../server/wallpaper/ai/recommend';
import WallpaperAIStyleMatchFunc from '../../server/wallpaper/ai/styleMatch';
import WallpaperAIKeywordsFunc from '../../server/wallpaper/ai/keywords';

export default {
  [NodeIPCServerUrl.WallpaperAISkills]: WallpaperAISkillsFunc,
  [NodeIPCServerUrl.WallpaperAIRecommend]: WallpaperAIRecommendFunc,
  [NodeIPCServerUrl.WallpaperAIStyleMatch]: WallpaperAIStyleMatchFunc,
  [NodeIPCServerUrl.WallpaperAIKeywords]: WallpaperAIKeywordsFunc,
};
