import { Badge } from '../../../../../openclaw/components/ui/badge';
import type { AIKKRuntimeEvent } from '../../../../../../apis/ai/aiKK';

/** 状态徽章类型 */
type StatusBadgeVariant = 'success' | 'warning' | 'destructive' | 'secondary';

/** 最近事件列表属性 */
interface AIKKRecentEventsListProps {
  /** 最近事件列表 */
  events: AIKKRuntimeEvent[];
  /** 更新时间 */
  updatedAt: number | null;
}

/** 运行事件名称映射 */
const EVENT_TYPE_LABEL: Record<AIKKRuntimeEvent['type'], string> = {
  gateway: 'Gateway',
  agent: 'Agent',
  chat: '聊天',
  desktop: '桌面',
  notify: '通知',
  model: '模型',
  voice: '语音',
  deploy: '部署',
  guardian: '守护',
  service: '服务',
};

/** 运行事件徽章映射 */
const EVENT_LEVEL_VARIANT: Record<AIKKRuntimeEvent['level'], StatusBadgeVariant> = {
  info: 'secondary',
  success: 'success',
  warning: 'warning',
  error: 'destructive',
};

/** 格式化时间 */
const formatTime = (time: number | null): string => {
  if (!time) {
    return '暂无';
  }
  return new Date(time).toLocaleString();
};

/** aiKK 最近事件列表 */
export function AIKKRecentEventsList({ events, updatedAt }: AIKKRecentEventsListProps) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-medium text-foreground/70">
          最近事件
        </span>
        <span className="text-[12px] text-muted-foreground">
          更新于 {formatTime(updatedAt)}
        </span>
      </div>
      <div className="space-y-2">
        {events.length > 0 ? (
          events.map((event) => (
            <div
              key={event.id}
              className="flex items-start justify-between gap-3 rounded-lg bg-background/60 px-3 py-2"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge variant={EVENT_LEVEL_VARIANT[event.level]}>
                    {EVENT_TYPE_LABEL[event.type]}
                  </Badge>
                  <span className="text-[12px] text-muted-foreground">
                    {formatTime(event.time)}
                  </span>
                </div>
                <p className="text-[13px] text-foreground/80 leading-relaxed">
                  {event.message}
                </p>
              </div>
            </div>
          ))
        ) : (
          <div className="rounded-lg bg-background/60 px-3 py-4 text-[13px] text-muted-foreground">
            暂无运行事件
          </div>
        )}
      </div>
    </div>
  );
}

export default AIKKRecentEventsList;
