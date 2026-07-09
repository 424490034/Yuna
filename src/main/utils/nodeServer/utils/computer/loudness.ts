import loudness from 'loudness';

export async function updateVolume(num: number | string) {
  if (num === 0) {
    await loudness.setMuted(true);
  } else {
    await loudness.setMuted(false);
    await loudness.setVolume(+num);
  }
}

export async function getVolume(): Promise<number> {
  const vol = await loudness.getVolume();

  return vol;
}

export async function getMuted(): Promise<boolean> {
  const result = await loudness.getMuted();

  return result;
}

export async function setMuted(isMute: boolean) {
  await loudness.setMuted(isMute);
}
