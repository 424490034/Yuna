/**
 * 开发者页的请求日志卡。
 */
import type { ReactElement } from 'react';
import { Card, Hint, Table } from './developerWorkspaceStyled';
import type { ApiRequestLog } from '../../../../../../../../shared/localLlm/apiServer';

// 日志卡属性
interface DeveloperLogCardProps {
  logs: ApiRequestLog[];
}

// 请求日志卡
export function DeveloperLogCard(props: DeveloperLogCardProps): ReactElement {
  return (
    <Card>
      <Hint>请求日志（最近 {props.logs.length} 条）</Hint>
      <Table>
        <thead>
          <tr>
            <th>时间</th>
            <th>路径</th>
            <th>模型</th>
            <th>状态</th>
            <th>耗时</th>
            <th>流式</th>
          </tr>
        </thead>
        <tbody>
          {props.logs.slice(0, 50).map((log) => (
            <tr key={log.id}>
              <td>{new Date(log.at).toLocaleTimeString()}</td>
              <td>{log.path}</td>
              <td>{log.model ?? log.requestedModel ?? ''}</td>
              <td>{log.status ?? ''}</td>
              <td>{log.durationMs !== undefined ? `${log.durationMs}ms` : ''}</td>
              <td>{log.stream ? '是' : ''}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
