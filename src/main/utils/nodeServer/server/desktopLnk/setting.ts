import { SystemSettingKeys } from '../../../../consts/systemSettings';
import { openSettings } from '../../../windowOrder';
import { LogicFuncProps } from '../../router';

export type SystemSettingRequest = {
  type?: SystemSettingKeys;
};

type SystemSettingProps = LogicFuncProps<void, SystemSettingRequest>;

// info 打开我的电脑
export default async (props: SystemSettingProps) => {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = props;

  openSettings(rest.type);

  return 'success';
};
