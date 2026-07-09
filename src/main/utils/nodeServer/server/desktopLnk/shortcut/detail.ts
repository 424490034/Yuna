import { z } from 'zod';
import { LogicFuncProps } from '../../../router';
import { DesktopAppShortcutList } from '../../../store/desktopLnk/shortcut';
import { fieldVerify } from '../../../utils/fieldVerify';
import { ShortcutSqlModel } from '../../../types/desktopLnk/ShortcutSql';

export type DesktopAppShortcutDetailRequest = {
  id?: number;
  name?: string;
};

export type DesktopAppShortcutDetailResponse = ShortcutSqlModel;

type DesktopAppShortcutDetailProps = LogicFuncProps<
  DesktopAppShortcutDetailResponse,
  DesktopAppShortcutDetailRequest
>;

const filedInsertShortcut = z.object({
  id: z.number().optional(),
  name: z.string().optional(),
});

// info 查询
export default async (requestData: DesktopAppShortcutDetailProps) => {
  const {
    requestBody: { body },
  } = requestData;

  const verifyData = fieldVerify<DesktopAppShortcutDetailRequest>(
    filedInsertShortcut,
    body,
  );

  return await DesktopAppShortcutList.detail(verifyData);
};
