/**
 * 开发者页的请求日志卡。
 */
import type { ReactElement } from 'react';
import { Card, Hint, Table } from './developerWorkspaceStyled';
import type { ApiRequestLog } from '../../../../../../../../shared/localLlm/apiServer';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 日志卡属性
interface DeveloperLogCardProps {
  logs: ApiRequestLog[];
}

// 请求日志卡
export function DeveloperLogCard(props: DeveloperLogCardProps): ReactElement {
  // 当前语言翻译函数
  const t = useLocalLlmT();
  return (
    <Card>
      <Hint>{t('llm.请求日志（最近 {{p0}} 条）', { p0: props.logs.length })}</Hint>
      <Table>
        <thead>
          <tr>
            <th>{t('llm.时间')}</th>
            <th>{t('llm.路径')}</th>
            <th>{t('llm.模型')}</th>
            <th>{t('llm.状态')}</th>
            <th>{t('llm.耗时')}</th>
            <th>{t('llm.流式')}</th>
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
              <td>{log.stream ? t('llm.是') : ''}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  );
}
