import { SystemFileKeys } from '../../../../consts/fileType/type';
import { LogicFuncProps } from '../../router';
import { QuickOpenListModel } from '../../store/systemFile/quickOpenList';
import { PageTypeProps } from '../../types';

export type QuickQueryRequest = {
  status?: SystemFileKeys;
} & PageTypeProps;

type CreateProjectProps = LogicFuncProps<void, QuickQueryRequest>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (!body) {
    return 'error';
  }

  await QuickOpenListModel.query(body);

  return 'success';
}
