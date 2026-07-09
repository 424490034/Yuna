import { LogicFuncProps } from '../../../router';
import { setMuted } from '../../../utils/computer/loudness';

type SystemUpdateVolumeMuteProps = LogicFuncProps<
  number,
  {
    isMute: boolean;
  }
>;

export default async (requestData: SystemUpdateVolumeMuteProps) => {
  const {
    requestBody: {
      body: { isMute },
    },
  } = requestData;

  await setMuted(isMute);

  return 'success';
};
