/**
 * 引擎启动故障诊断卡：拉取最近一次引擎故障并给出分类与排查步骤。
 */
import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { MedicineBoxOutlined, ReloadOutlined } from '@ant-design/icons';
import type { LocalLlmDiagnoseFaultResponse } from '../../../../../../../shared/localLlm/contracts';
import { localLlmApi } from '../apis/localLlmApi';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { ChipPill } from '../theme/plinthShell.styles';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 诊断容器
const Box = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 18px;
  background: ${theme.overlay};
`;

// 诊断标题
const Title = styled.strong`
  font-size: 14px;
  font-weight: 600;
  color: ${theme.textPrimary};
`;

// 步骤列表
const Steps = styled.ol`
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
  line-height: 1.55;
  color: ${theme.textSecondary};
`;

// 属性
interface EngineDiagnosticsCardProps {
  // 是否作为独立大卡（含卡片标题）
  standalone?: boolean;
}

// 诊断卡组件
export function EngineDiagnosticsCard({ standalone = false }: EngineDiagnosticsCardProps): ReactElement {
  const t = useLocalLlmT();
  // 诊断结果
  const [result, setResult] = useState<LocalLlmDiagnoseFaultResponse | null>(null);
  // 查询中
  const [loading, setLoading] = useState(false);

  // 拉取最近故障诊断
  const run = useCallback(async () => {
    if (loading) return;
    setLoading(true);
    try {
      setResult(await localLlmApi.diagnoseLastFault());
    } catch {
      setResult({ hasFault: false, faultCode: null, diagnosis: null });
    } finally {
      setLoading(false);
    }
  }, [loading]);

  const inner = (
    <>
      <div>
        <Button
          size={standalone ? 'middle' : 'small'}
          icon={result ? <ReloadOutlined /> : <MedicineBoxOutlined />}
          loading={loading}
          disabled={loading}
          onClick={() => void run()}
        >
          {result ? t('llm.重新诊断') : t('llm.诊断最近启动故障')}
        </Button>
      </div>
      {result ? (
        result.hasFault && result.diagnosis ? (
          <>
            <Title>{t(`llm.${result.diagnosis.title}`)}</Title>
            <div>
              <ChipPill $tone="warning">
                {t('llm.故障码：{{p0}}', { p0: result.faultCode ?? t('llm.未知') })}
              </ChipPill>
            </div>
            <Steps>
              {result.diagnosis.steps.map((step) => (
                <li key={step}>{t(`llm.${step}`)}</li>
              ))}
            </Steps>
          </>
        ) : (
          <span>
            {t('llm.最近没有引擎启动故障记录（或快照已被清理），运行状态正常。')}
          </span>
        )
      ) : null}
    </>
  );

  if (standalone) {
    return (
      <Box>
        <Title>{t('llm.引擎启动故障智能诊断')}</Title>
        {inner}
      </Box>
    );
  }
  return <Box>{inner}</Box>;
}
