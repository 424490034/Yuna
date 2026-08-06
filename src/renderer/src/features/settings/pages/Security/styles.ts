import styled from 'styled-components';
import { Space } from 'antd';
import { ThemeColor } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { FontFamily } from '../../../../styles/FontFamily';

/** 页面容器：继承设置页 tile 卡片容器宽度，垂直布局 */
export const Wrapper = styled(Space)`
  width: min(96%, 1000px);
  margin: 0 7px !important;
`;

/** 页面头部：标题 + 说明 + 操作按钮行 */
export const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 4px;
`;

/** 头部左侧：标题与说明 */
export const HeaderText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 页面标题 — 档案柜标识 */
export const Title = styled.div`
  font-size: ${FontSize.XLarge};
  font-weight: ${FontWeight.SemiBold};
  color: ${ThemeColor.TextPrimary};
`;

/** 页面副标题说明 */
export const SubTitle = styled.div`
  font-size: ${FontSize.Small};
  color: ${ThemeColor.TextDesc};
  line-height: 1.5;
`;

/** 摘要区：档案柜抽屉面板，统计已签发/待签发数量 */
export const SummaryBar = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  border-radius: 4px;
  background: ${ThemeColor.DossierGround};
  border: 1px solid ${ThemeColor.DossierBorder};
`;

/** 摘要条目 — 档案计数行 */
export const SummaryItem = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: ${FontSize.Medium};
  color: ${ThemeColor.TextPrimary};
`;

/** 计数数字 — 等宽档案编号感 */
export const SummaryCount = styled.span`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
  color: ${ThemeColor.DossierInk};
`;

/** 摘要条目分隔符 — 档案柜金属隔板 */
export const SummaryDivider = styled.span`
  width: 1px;
  height: 14px;
  background: ${ThemeColor.DossierBorder};
`;

/** 列表区域 */
export const ListArea = styled.div`
  width: 100%;
`;

/** 绑定卡片 — 档案纸：纸面背景 + 纸边 + 左侧档案袋折舌 */
export const BindCard = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 64px;
  padding: 12px 16px;
  border-radius: 4px;
  background: ${ThemeColor.DossierBackground};
  border: 1px solid ${ThemeColor.DossierBorder};
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  transition:
    background 0.2s ease,
    border-color 0.2s ease,
    box-shadow 0.2s ease;

  &:hover {
    background: ${ThemeColor.DossierHoverBackground};
    border-color: ${ThemeColor.DossierInk};
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  }
`;

/** 档案编号槽 — 等宽编号牌（TOTP-001） */
export const BindIcon = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  min-width: 78px;
  padding: 4px 8px;
  border-radius: 3px;
  border: 1px solid ${ThemeColor.DossierBorder};
  background: ${ThemeColor.DossierGround};
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.SemiBold};
  color: ${ThemeColor.DossierInk};
  letter-spacing: 0.5px;
`;

/** 卡片中部内容 */
export const BindInfo = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 绑定名称 — 档案标题 */
export const BindName = styled.div`
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Medium};
  color: ${ThemeColor.TextPrimary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 绑定元信息行 — 印章 + 归档日期 */
export const BindMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: ${FontSize.XSmall};
  color: ${ThemeColor.TextDesc};
`;

/** 绑定创建日期 — 等宽归档日期 */
export const BindDate = styled.span`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  color: ${ThemeColor.TextDesc};
`;

/** 卡片右侧操作区 */
export const CardActions = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
`;

/** 空状态提示 */
export const EmptyText = styled.div`
  padding: 32px 0;
  text-align: center;
  font-size: ${FontSize.Small};
  color: ${ThemeColor.TextDesc};
`;

/** 状态印章 — 矩形印章，已批准(绿)/待签发(橙) */
export const StatusTag = styled.span<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 3px;
  border: 1.5px solid ${(props) => (props.$active ? ThemeColor.Success : ThemeColor.Warning)};
  background: ${(props) => (props.$active ? ThemeColor.StampApprovedBg : ThemeColor.StampPendingBg)};
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Bold};
  letter-spacing: 1px;
  text-transform: uppercase;
  color: ${(props) => (props.$active ? ThemeColor.Success : ThemeColor.Warning)};
  transform: rotate(-2deg);
`;

/** 状态圆点 — 印泥点，用于摘要计数指示 */
export const StatusDot = styled.span<{ $active: boolean }>`
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: ${(props) => (props.$active ? ThemeColor.Success : ThemeColor.Warning)};
`;

