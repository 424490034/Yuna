// info 二进制安装偏好 hook — 复刻旧 usePreference 元组语义
// info 读：挂载时经 nodeServer AIControlQuery 拉取 AIControl 记录并提取安装偏好键
// info 写：setValue 乐观更新本地值 + editRun 单键 patch，落主进程 AIControlModel 存储
// info （后端安装管线 getBinaryInstallSettings 从同一 AIControl 存储读取，读写同口径）
// info 值直接存 BinaryInstallSettings 对象本身，不做 JSON 字符串化（与后端读取形状一致）
import { useCallback, useEffect, useState } from 'react';
import { BINARY_INSTALL_PREFERENCE_KEY } from '../../../../../../../../shared/data/presets/binaryTools';
import type { BinaryInstallSettings } from '../../../../../../../../shared/types/binary';
import { useAIControlEdit, useAIControlQuery } from '../../apis/aiControl';

/** 二进制安装偏好 hook：[已持久化值, 写入函数] 元组，挂载查询 + 乐观写入 */
export function useBinaryInstallPreference(): [
  BinaryInstallSettings | undefined,
  (value: BinaryInstallSettings) => void,
] {
  // info 挂载时自动查询 AIControl 配置记录
  const [queryRes] = useAIControlQuery();
  // info 已持久化安装偏好（查询完成或键缺失前为 undefined）
  const [value, setValueState] = useState<BinaryInstallSettings | undefined>(undefined);
  // info patch 编辑 AIControl 配置
  const [, editRun] = useAIControlEdit();

  // info 查询响应到达后提取安装偏好（键缺失时保持 undefined，与旧 usePreference 一致）
  useEffect(() => {
    const prefs = queryRes.data;
    if (!prefs) return;
    const raw = prefs[BINARY_INSTALL_PREFERENCE_KEY];
    if (raw === undefined || raw === null) return;
    setValueState(raw as BinaryInstallSettings);
  }, [queryRes.data]);

  // info 写入安装偏好：本地乐观更新 + nodeServer patch 落 AIControl（失败静默，保持旧语义）
  const setValue = useCallback(
    (newValue: BinaryInstallSettings) => {
      setValueState(newValue);
      void editRun({ data: { [BINARY_INSTALL_PREFERENCE_KEY]: newValue } }).catch(() => {});
    },
    [editRun],
  );

  return [value, setValue];
}
