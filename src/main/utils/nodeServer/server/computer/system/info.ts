import si from 'systeminformation';

export default async () => {
  const system = await si.system();

  return system;
};
