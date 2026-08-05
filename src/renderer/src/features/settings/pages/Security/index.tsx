import { useCallback, useMemo, useState } from 'react';
import { useTotpBinds } from '../../../../apis/totp';
import { TotpBindList } from './components/TotpBindList';
import { TotpBindPopover } from './components/TotpBindPopover';
import { TotpVerifyModal } from './components/TotpVerifyModal';
import { Wrapper, Title } from './styles';
import type { TotpBind } from './components/types';

/** 外部访问安全页面 — TOTP 绑定管理 */
export const SecurityPage = () => {
  /** 绑定列表请求 */
  const [{ data: res, loading }, refresh] = useTotpBinds();

  /** 当前验证的目标绑定 */
  const [verifyBind, setVerifyBind] = useState<TotpBind | null>(null);

  /** 绑定列表 */
  const binds = useMemo(() => res?.binds ?? [], [res?.binds]);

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
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Title>外部访问安全</Title>
        <TotpBindPopover onBound={handleRefresh} />
      </div>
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
