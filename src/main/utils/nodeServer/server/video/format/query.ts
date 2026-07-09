import { LogicFuncProps } from '../../../router';

type QueryVideoFormatListProps = LogicFuncProps<void, void>;

export default async function (requestData: QueryVideoFormatListProps) {
  const {
    requestBody: { body },
  } = requestData;

  return body;
}
