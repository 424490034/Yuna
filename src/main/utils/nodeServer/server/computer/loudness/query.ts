import { getMuted, getVolume } from '../../../utils/computer/loudness';

export default async () => {
  const isMute = await getMuted();

  const systemVolume = !isMute ? await getVolume() : 0;

  return {
    volume: systemVolume,
    isMute,
  };
};
