import { useCallback, useMemo, useState } from 'react';
import {
  ClockCircleOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { useTotpBinds } from '../../../../apis/totp';
import { TotpBindList } from './components/TotpBindList';
import { TotpBindPopover } from './components/TotpBindPopover';
import { TotpVerifyModal } from './components/TotpVerifyModal';
import {
  Wrapper,
  Header,
  HeaderText,
  HeaderAction,
  Title,
  SubTitle,
  SummaryGrid,
  SummaryCard,
  SummaryIcon,
  SummaryBody,
  SummaryLabel,
  SummaryValueRow,
  SummaryCount,
  SummaryUnit,
} from './styles';
import type { TotpBind } from './components/types';

/** 外部访问安全页面 — TOTP 绑定管理 */
export const SecurityPage = () => {
  /** 绑定列表请求 */
  const [{ data: res, loading }, refresh] = useTotpBinds();

  /** 当前验证的目标绑定 */
  const [verifyBind, setVerifyBind] = useState<TotpBind | null>(null);

  /** 绑定列表 */
  const binds = useMemo(() => res?.binds ?? [], [res?.binds]);

  /** 已启用绑定数量 */
  const activeCount = useMemo(
    () => binds.filter((bind) => bind.status === 'active').length,
    [binds],
  );

  /** 待确认绑定数量 */
  const pendingCount = useMemo(
    () => binds.filter((bind) => bind.status === 'pending').length,
    [binds],
  );

  /** 刷新列表 */
  const handleRefresh = useCallback(() => {
    refresh();
  }, [refresh]);

  /** 打开验证弹窗 */
  const handleOpenVerify = useCallback((bind: TotpBind) => {
    setVerifyBind(bind);
  }, []);

  /** 关闭验证弹窗 */
  const handleCloseVerify = useCallback(() => {
    setVerifyBind(null);
  }, []);

  return (
    <Wrapper>
      <Header>
        <HeaderText>
          <Title>外部访问安全</Title>
          <SubTitle>
            管理外部局域网访问的 TOTP 二次验证绑定，为远程连接提供安全保护
          </SubTitle>
        </HeaderText>
        <HeaderAction>
          <TotpBindPopover onBound={handleRefresh} />
        </HeaderAction>
      </Header>
      <SummaryGrid aria-label="TOTP 档案统计">
        <SummaryCard>
          <SummaryIcon $active aria-hidden="true">
            <SafetyCertificateOutlined />
          </SummaryIcon>
          <SummaryBody>
            <SummaryLabel>已签发</SummaryLabel>
            <SummaryValueRow>
              <SummaryCount>{activeCount}</SummaryCount>
              <SummaryUnit>份档案</SummaryUnit>
            </SummaryValueRow>
          </SummaryBody>
        </SummaryCard>
        <SummaryCard>
          <SummaryIcon $active={false} aria-hidden="true">
            <ClockCircleOutlined />
          </SummaryIcon>
          <SummaryBody>
            <SummaryLabel>待签发</SummaryLabel>
            <SummaryValueRow>
              <SummaryCount>{pendingCount}</SummaryCount>
              <SummaryUnit>份档案</SummaryUnit>
            </SummaryValueRow>
          </SummaryBody>
        </SummaryCard>
      </SummaryGrid>
      <TotpBindList
        binds={binds}
        loading={loading}
        onVerify={handleOpenVerify}
        onChanged={handleRefresh}
      />
      <TotpVerifyModal
        open={!!verifyBind}
        bind={verifyBind}
        onClose={handleCloseVerify}
      />
    </Wrapper>
  );
};

export default SecurityPage;
