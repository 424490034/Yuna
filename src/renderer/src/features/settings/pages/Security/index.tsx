import { useCallback, useMemo, useState } from 'react';
import { useTotpBinds } from '../../../../apis/totp';
import { TotpBindList } from './components/TotpBindList';
import { TotpBindPopover } from './components/TotpBindPopover';
import { TotpVerifyModal } from './components/TotpVerifyModal';
import {
  Wrapper,
  Header,
  HeaderText,
  Title,
  SubTitle,
  SummaryBar,
  SummaryItem,
  SummaryCount,
  SummaryDivider,
  StatusDot,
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
    <Wrapper size={8} orientation="vertical">
      <Header>
        <HeaderText>
          <Title>外部访问安全</Title>
          <SubTitle>
            管理外部局域网访问的 TOTP 二次验证绑定，为远程连接提供安全保护
          </SubTitle>
        </HeaderText>
        <TotpBindPopover onBound={handleRefresh} />
      </Header>
      <SummaryBar>
        <SummaryItem>
          <StatusDot $active />
          已签发 <SummaryCount>{activeCount}</SummaryCount> 份档案
        </SummaryItem>
        <SummaryDivider />
        <SummaryItem>
          <StatusDot $active={false} />
          待签发 <SummaryCount>{pendingCount}</SummaryCount> 份档案
        </SummaryItem>
      </SummaryBar>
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
