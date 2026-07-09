import { ExclamationCircleOutlined, InboxOutlined, LoadingOutlined } from '@ant-design/icons';

interface FeedbackStateProps {
  state: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  action?: React.ReactNode;
}

/** 反馈状态展示组件 */
export function FeedbackState({ state, title, description, action }: FeedbackStateProps) {
  /* 根据状态渲染对应图标 */
  const icon = state === 'loading'
    ? <LoadingOutlined style={{ fontSize: 32 }} className="text-primary" />
    : state === 'error'
      ? <ExclamationCircleOutlined style={{ fontSize: 32 }} className="text-destructive" />
      : <InboxOutlined style={{ fontSize: 32 }} className="text-muted-foreground" />;

  return (
    <div className="flex flex-col items-center justify-center py-8 text-center">
      <div className="mb-3">{icon}</div>
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
