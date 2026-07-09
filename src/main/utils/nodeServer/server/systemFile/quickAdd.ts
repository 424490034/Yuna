import { SystemFile } from '../../../../consts/fileType';
import { LogicFuncProps } from '../../router';
import { QuickOpenListModel } from '../../store/systemFile/quickOpenList';

type CreateProjectProps = LogicFuncProps<void, SystemFile>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: { body },
  } = requestData;

  if (!body) {
    return 'error';
  }
  await QuickOpenListModel.add(body);

  return 'success';
}
