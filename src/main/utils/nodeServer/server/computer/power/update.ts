import { LogicFuncProps } from '../../../router';
import { setPowerAwake } from '../../../../native/power';

type SystemPowerUpdateProps = LogicFuncProps<
  boolean,
  {
    enable: boolean;
  }
>;

export default async (requestData: SystemPowerUpdateProps) => {
  const {
    requestBody: {
      body: { enable },
    },
  } = requestData;

  setPowerAwake(enable);

  return 'success';
};
