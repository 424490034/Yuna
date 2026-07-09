import si from 'systeminformation';

export default async () => {
  const battery = await si.battery();

  return battery;
};
