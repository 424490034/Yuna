import { openDownloads } from '../../../windowOrder';

// info 打开下载文件夹
export default async () => {
  openDownloads();
  return 'success';
};