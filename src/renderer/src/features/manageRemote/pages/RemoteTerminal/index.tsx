import { RemoteTerminalContent } from './RemoteTerminalContent';

/** 远程终端页面入口（仅组装，业务逻辑在 Content 组件） */
export const RemoteTerminalPage = (props: { params?: Record<string, unknown> }) => {
  return <RemoteTerminalContent initialParams={props.params} />;
};

export default RemoteTerminalPage;
