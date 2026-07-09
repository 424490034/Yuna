// info 开启/关闭桌面应用快捷键注册
import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { fieldVerify } from '../../../utils/fieldVerify';
import { ElectronControlModel } from '../../../store/electron/control';

export type UpdateAppShortcutRequest = {
  isOpenAppShortcut: boolean;
};

type UpdateAppShortcutProps = LogicFuncProps<void, UpdateAppShortcutRequest>;

// info 字段检验
const fieldOpenAppShortcut = z.object({
  isOpenAppShortcut: z.boolean(),
});

export default async function (requestData: UpdateAppShortcutProps) {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<UpdateAppShortcutRequest>(
    fieldOpenAppShortcut,
    body,
  );

  await ElectronControlModel.update(verifyData);

  return 'success';
}
