import { LogicFuncProps } from '../../../router';
import { updateVolume } from '../../../utils/computer/loudness';

type SystemUpdateVolumeProps = LogicFuncProps<
  number,
  {
    volume: number;
  }
>;

export default async (requestData: SystemUpdateVolumeProps) => {
  const {
    requestBody: {
      body: { volume },
    },
  } = requestData;

  await updateVolume(volume);

  return 'success';
};
