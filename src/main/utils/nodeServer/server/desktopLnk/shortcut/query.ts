import { LogicFuncProps } from '../../../router';
import { DesktopAppShortcutList } from '../../../store/desktopLnk/shortcut';
import {
  ShortcutSourceType,
  ShortcutSqlModel,
} from '../../../types/desktopLnk/ShortcutSql';

export type DesktopAppShortcutQueryRequest = {
  name?: string;
  type?: ShortcutSourceType;
  open?: number;
  global?: number;
};

export type DesktopAppShortcutQueryResponse = {
  list: ShortcutSqlModel[];
};

type DesktopAppShortcutQueryProps = LogicFuncProps<
  void,
  DesktopAppShortcutQueryRequest
>;

// info 查询
export default async (requestData: DesktopAppShortcutQueryProps) => {
  const {
    requestBody: { body },
  } = requestData;

  const results = await DesktopAppShortcutList.queryAll(body);

  return {
    list: results,
  };
};
