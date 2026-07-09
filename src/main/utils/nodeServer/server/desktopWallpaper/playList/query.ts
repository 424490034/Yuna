import { Header } from '../../../../../../renderer/src/consts/request';
import { LogicFuncProps } from '../../../router';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { PageTypeProps } from '../../../types';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';
import {
  DesktopVideoPlayListType,
  DesktopVideoPlayToListType,
} from '../../../types/desktopWallpaper/desktopVideoPlayList';
import { REQData } from '../list/query';

export type VideoDesktopPlayListQueryRequest = Partial<PageTypeProps> & {
  name?: string;
};

export type DesktopVideoPlayListTypeResponse = DesktopVideoPlayListType & {
  wallpapers: (DesktopVideoPlayToListType & DesktopWallpaperModel)[];
  wallpaperIds: number[];
};
export type VideoDesktopPlayListQueryResponse = PageTypeProps & {
  list: DesktopVideoPlayListTypeResponse[];
  total: number;
};

type VideoDesktopCreateProps = LogicFuncProps<
  void,
  VideoDesktopPlayListQueryRequest
>;

export default async function (requestData: VideoDesktopCreateProps) {
  const {
    requestBody: { body },
    responseBody,
  } = requestData;

  const page =
    body.page || (responseBody as unknown as REQData).req.headers[Header.Page];

  const pageSize =
    body.pageSize ||
    (responseBody as unknown as REQData).req.headers[Header.Size];

  return await DesktopVideoPlayList.query({
    ...body,
    page,
    pageSize,
  });
}
