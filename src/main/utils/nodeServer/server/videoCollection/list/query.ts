import { Header } from '../../../../../../renderer/src/consts/request';
import { LogicFuncProps } from '../../../router';
import { VideoCollectionStore, VideoCollectionTypeResponse } from '../../../store/dlna/videoCollection';
import { PageTypeProps } from '../../../types';

export type VideoCollectionQueryRequest = Partial<PageTypeProps> & { name?: string };

export type VideoCollectionQueryResponse = PageTypeProps & {
  list: VideoCollectionTypeResponse[];
  total: number;
};

type Props = LogicFuncProps<void, VideoCollectionQueryRequest>;

export type REQData = { req: { headers: Record<string, string | number> } };

export default async function (requestData: Props) {
  const {
    requestBody: { body },
    responseBody,
  } = requestData;

  const page = body.page || (responseBody as unknown as REQData).req.headers[Header.Page];
  const pageSize = body.pageSize || (responseBody as unknown as REQData).req.headers[Header.Size];

  return await VideoCollectionStore.query({
    ...body,
    page,
    pageSize,
  });
}

