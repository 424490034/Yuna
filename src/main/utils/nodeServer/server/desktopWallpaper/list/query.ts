import { Header } from '../../../../../../renderer/src/consts/request';
import { KnexQueryReturn } from '../../../../sqlite3/knex';
import { LogicFuncProps } from '../../../router';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { PageTypeProps } from '../../../types';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';

export type VideoDesktopQueryRequest = Partial<PageTypeProps> & {
  name?: string;
  type?: string;
};

export type VideoDesktopQueryResponse = KnexQueryReturn<DesktopWallpaperModel>;

type VideoDesktopQueryProps = LogicFuncProps<
  VideoDesktopQueryResponse,
  VideoDesktopQueryRequest
>;

export type REQData = {
  req: {
    headers: {
      [Header.Page]: string;
      [Header.Size]: string;
    };
  };
};

export default async function (requestData: VideoDesktopQueryProps) {
  const {
    requestBody: { body },
    responseBody,
  } = requestData;

  const page =
    body.page || (responseBody as unknown as REQData).req.headers[Header.Page];

  const pageSize =
    body.pageSize ||
    (responseBody as unknown as REQData).req.headers[Header.Size];

  const data = await DesktopWallpaper.queryWallpaper({
    ...body,
    page,
    pageSize,
  });
  return data;
}
