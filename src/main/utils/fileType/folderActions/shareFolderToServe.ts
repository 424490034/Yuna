import { randomCode } from '../../nodeServer/utils/randomCode';
import { dynamicCreateDownloadRouter } from '../../nodeServer/utils/staticResourceHost';

export const shareFolderToServe = async (folderPath: string) => {
  await dynamicCreateDownloadRouter({
    absolutePath: folderPath,
    routePrefix: randomCode(),
  });
};
