import { LogicFuncProps } from '../../../router';
import { setMicVolume } from '../../../../native/microphone';

type UpdateMicResponse = void;

type UpdateMicRequest = {
  volume?: number;
  isMute?: boolean;
};

type UpdateMicProps = LogicFuncProps<UpdateMicResponse, UpdateMicRequest>;

export default async function (requestData: UpdateMicProps) {
  const {
    requestBody: { body },
  } = requestData;

  setMicVolume(body);

  return 'success';
}
