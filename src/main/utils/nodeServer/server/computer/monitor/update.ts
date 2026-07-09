import { LogicFuncProps } from '../../../router';
import { setMonitorState } from '../../../../native/monitor';

type UpdateMonitorResponse = void;

type UpdateMonitorRequest = {
  turnOff: boolean;
};

type UpdateMonitorProps = LogicFuncProps<
  UpdateMonitorResponse,
  UpdateMonitorRequest
>;

export default async function (requestData: UpdateMonitorProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { turnOff } = body;

  setMonitorState(turnOff);

  return 'success';
}
