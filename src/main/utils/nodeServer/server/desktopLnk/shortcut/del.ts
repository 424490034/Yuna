import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopAppShortcutList } from '../../../store/desktopLnk/shortcut';
import { fieldVerify } from '../../../utils/fieldVerify';
import { removeShortcut } from '../../../../mainGlobalShortcut/removeShortcut';

export type DesktopAppShortcutDelRequest = {
  id: number;
};

type DesktopAppShortcutDelProps = LogicFuncProps<
  void,
  DesktopAppShortcutDelRequest
>;

const filedInsertShortcut = z.object({
  id: z.number(),
});

// info 查询
export default async (requestData: DesktopAppShortcutDelProps) => {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<DesktopAppShortcutDelRequest>(
    filedInsertShortcut,
    body,
  );

  // info 移除前 查询是否存在已注册快捷键
  const info = await DesktopAppShortcutList.detail({ id: verifyData.id });

  if (info.registerStatus === 1 && info.shortcut && info.global === 1) {
    // info 进行快捷键移除
    removeShortcut(info.shortcut);
  }

  await DesktopAppShortcutList.delShortcut(verifyData.id);

  return 'success';
};
