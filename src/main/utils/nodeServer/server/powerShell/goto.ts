import { gotoPowerShell } from '../../../powerShell';
import { LogicFuncProps } from '../../router';

type PowerShellGoToRequest = {
  page: number;
};

type PowerShellGoToProps = LogicFuncProps<void, PowerShellGoToRequest>;

export default async function (requestData: PowerShellGoToProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { page } = body;

  await gotoPowerShell(String(page));

  return 'success';
}
