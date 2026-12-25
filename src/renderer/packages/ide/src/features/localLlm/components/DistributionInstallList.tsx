/**
 * 受信分发清单中的可安装版本列表。
 *
 * 仅展示模块标识与版本号，下载地址与签名校验由主进程负责；
 * 安装期间所有安装按钮统一 loading 并禁用，避免重复提交。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import type { LocalLlmInstallableModule } from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import {
  DistributionLabel,
  DistributionRow,
  DistributionSection,
} from './localLlm.styles';

// 可安装版本列表属性
interface DistributionInstallListProps {
  // 当前可安装的模块版本
  modules: readonly LocalLlmInstallableModule[];
  // 页面当前进行中的动作集合
  pending: ReadonlySet<LocalLlmAction>;
  // 请求安装指定版本
  onInstall: (moduleId: string, moduleVersion: string) => Promise<void>;
}

// 受信分发模块安装入口
export function DistributionInstallList(
  props: DistributionInstallListProps,
): ReactElement | null {
  const t = useLocalLlmT();
  if (props.modules.length === 0) {
    return null;
  }
  const busy = props.pending.has('installModule');
  return (
    <DistributionSection role="group" aria-label={t('llm.可安装的模块版本')}>
      <DistributionLabel>{t('llm.可安装版本：')}</DistributionLabel>
      {props.modules.map((item) => (
        <DistributionRow key={`${item.moduleId}@${item.moduleVersion}`}>
          <DistributionLabel>
            {item.moduleId} · {item.moduleVersion}
          </DistributionLabel>
          <Button
            type="text"
            shape="circle"
            size="small"
            icon={<DownloadOutlined />}
            title={t('llm.下载并安装 {{p0}}', { p0: item.moduleVersion })}
            aria-label={t('llm.下载并安装 {{p0}}', { p0: item.moduleVersion })}
            loading={busy}
            disabled={busy}
            onClick={() => {
              void props.onInstall(item.moduleId, item.moduleVersion);
            }}
          />
        </DistributionRow>
      ))}
    </DistributionSection>
  );
}
