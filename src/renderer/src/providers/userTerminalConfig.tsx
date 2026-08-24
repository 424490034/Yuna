import React, {
  useContext,
  useState,
  ReactNode,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { useDebouncedCallback } from 'use-debounce';
import { v4 as uuidV4 } from 'uuid';
import { IpcMainKey } from '../consts/ipcRenderer';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../reducers';
import { WindowActionKey } from '../consts/windowAction';

type UserTerminalConfigProviderProps = {
  children: ReactNode;
};

export type TerminalType = {
  id?: string; // 唯一id
  order?: string; // 运行指令
  projectId?: string; // 项目id
  projectName: string; // 执行简述
  projectPath?: string; // 执行地址
  autoExec?: boolean; // 是否自动执行
  env?: Record<string, string>; // 终端进程注入环境变量（编码 CLI 启动用）
};

// info 默认终端（初始时即存在，避免首次"新增"覆盖占位终端）
const DEFAULT_TERMINAL: TerminalType = {
  id: 'init-key',
  projectName: '终端 1',
};

type UserTerminalConfigConfig = {
  terminalGlobalList: TerminalType[];
  addTerminal: (data: TerminalType) => void;
  nodeAddTerminal: (data: TerminalType) => void;
  delTerminal: (id: string) => void;
  // info 重启会话：删除指定终端并追加新终端（一次更新，避免 del+add 闭包过期）
  replaceTerminal: (id: string, data: TerminalType) => void;
  clearTerminal: () => void;
  terminalKey: string;
  setTerminalKey: (data: string) => void;
};

const InitialUserTerminalConfigConfig: UserTerminalConfigConfig = {
  terminalGlobalList: [DEFAULT_TERMINAL],
  nodeAddTerminal: () => null,
  addTerminal: () => null,
  delTerminal: () => null,
  replaceTerminal: () => null,
  clearTerminal: () => null,
  terminalKey: 'init-key',
  setTerminalKey: () => null,
};

const UserTerminalConfigConfigContext = React.createContext(
  InitialUserTerminalConfigConfig,
);

export const UserTerminalConfigProvider = ({
  children,
}: UserTerminalConfigProviderProps) => {
  const wnapp = useSelector((state: AllReducers) => state.apps.terminal);

  const dispatch = useDispatch();

  const [terminalKey, setTerminalKey] = useState('init-key');

  const [terminalGlobalList, setTerminalGlobalList] = useState<TerminalType[]>([
    DEFAULT_TERMINAL,
  ]);

  const terminalGlobalListRef = useRef<TerminalType[]>(terminalGlobalList);

  const addTerminal = useCallback(
    ({ id, projectName = '默认终端', ...rest }: TerminalType) => {
      const uid = id ?? uuidV4();

      const newList = [
        ...terminalGlobalList,
        {
          ...rest,
          id: uid,
          projectName,
        },
      ];
      setTerminalGlobalList(newList);
      terminalGlobalListRef.current = newList;
      setTerminalKey(uid);
    },
    [terminalGlobalList],
  );

  // info 外部窗口指令新增终端（如 IDE 发送的 windowTerminalOrder）
  // info 若当前仅含默认终端且未被手动修改，则用参数终端替换；否则追加
  const nodeAddTerminal = useCallback(({ id, ...rest }: TerminalType) => {
    const list = terminalGlobalListRef.current;

    const uid = id ?? uuidV4();

    // info 判断是否仅含默认终端（id='init-key'），是则替换而非追加
    const isOnlyDefault =
      list.length === 1 && list[0].id === DEFAULT_TERMINAL.id;

    const item = { ...rest, id: uid };

    const newList = isOnlyDefault ? [item] : [...list, item];

    setTerminalGlobalList(newList);
    terminalGlobalListRef.current = newList;
    setTerminalKey(uid);
  }, []);

  const delTerminal = useCallback(
    (id: string) => {
      const list = terminalGlobalList.filter((item) => item.id !== id);
      setTerminalGlobalList(list);
      terminalGlobalListRef.current = list;
      setTerminalKey(list[list.length - 1]?.id || 'init-key');
    },
    [terminalGlobalList],
  );

  // info 重启会话：基于 ref 最新列表一次替换（删除目标终端 + 追加新终端）
  const replaceTerminal = useCallback((id: string, data: TerminalType) => {
    const list = terminalGlobalListRef.current.filter(
      (item) => item.id !== id,
    );
    const uid = data.id ?? uuidV4();
    const newList = [
      ...list,
      {
        ...data,
        id: uid,
        projectName: data.projectName || '默认终端',
      },
    ];
    setTerminalGlobalList(newList);
    terminalGlobalListRef.current = newList;
    setTerminalKey(uid);
  }, []);

  // info 重置终端列表为默认状态（含一个默认终端）
  const clearTerminal = useCallback(() => {
    setTerminalGlobalList([DEFAULT_TERMINAL]);
    terminalGlobalListRef.current = [DEFAULT_TERMINAL];
    setTerminalKey('init-key');
  }, []);

  const handleRegisterListen = useDebouncedCallback(
    () => {
      window.electron?.ipcRenderer.on(IpcMainKey.windowTerminalOrder, (arg) => {
        const order = (arg as TerminalType[])?.[0] as TerminalType;
        if (wnapp.hide) {
          dispatch({ type: WindowActionKey.TERMINAL, payload: 'mxmz' });
        } else {
          dispatch({ type: WindowActionKey.TERMINAL, payload: 'front' });
        }
        if (order) {
          nodeAddTerminal(order);
        }
      });
    },
    200,
    {
      leading: true,
      trailing: false,
    },
  );

  useEffect(() => {
    handleRegisterListen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <UserTerminalConfigConfigContext.Provider
      value={{
        terminalGlobalList,
        addTerminal,
        nodeAddTerminal,
        delTerminal,
        replaceTerminal,
        clearTerminal,
        terminalKey,
        setTerminalKey,
      }}
    >
      {children}
    </UserTerminalConfigConfigContext.Provider>
  );
};

export const useUserTerminalConfigContext = () =>
  useContext(UserTerminalConfigConfigContext);
