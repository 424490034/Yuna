// info ACP 权限内联卡样式（T25）：横幅卡 + 权限对象 + 四选项按钮组

import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontFamily } from '../../../../styles/FontFamily';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';

// info 权限卡容器（横幅式：warn 边强调待确认）
export const PermissionCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.MD};
  border: 1px solid ${Color.Warning};
  border-radius: ${Radius.Medium};
  background: ${Color.CardBg};
`;

// info 卡头行（标题 + 权限类型）
export const CardHead = styled.div`
  display: flex;
  align-items: baseline;
  gap: ${Spacing.SM};
`;

// info 卡标题
export const CardTitle = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextPrimary};
`;

// info 权限类型徽标（kind 原文：edit/execute 等）
export const KindTag = styled.span`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 权限对象（subject：文件路径等，等宽可换行）
export const SubjectText = styled.code`
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: ${Color.TextPrimary};
  word-break: break-all;
`;

// info 选项按钮行
export const OptionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Spacing.SM};
`;

// info 选项按钮（kind 语义色由 $tone 驱动；$disabled 与原生 disabled 同步禁用视觉）
export const OptionButton = styled.button<{ $tone: 'allow' | 'reject'; $disabled: boolean }>`
  padding: 3px ${Spacing.MD};
  border: 1px solid ${(p) => (p.$tone === 'allow' ? Color.Primary : Color.BorderColor)};
  border-radius: ${Radius.Small};
  background: ${(p) => (p.$tone === 'allow' ? Color.Primary : 'transparent')};
  color: ${(p) => (p.$tone === 'allow' ? Color.White : Color.TextPrimary)};
  font-size: ${FontSize.XSmall};
  cursor: pointer;
  opacity: ${(p) => (p.$disabled ? 0.5 : 1)};
  pointer-events: ${(p) => (p.$disabled ? 'none' : 'auto')};

  &:hover {
    opacity: 0.85;
  }
`;

// info 过期提示（epoch 不匹配：主进程拒绝后展示，引导刷新）
export const StaleHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.TextSecondary};
`;

// info 应答成功反馈条（应答送达后展示，随后随主进程 pending 推送收敛消失）
export const AnsweredHint = styled.span`
  font-size: ${FontSize.XSmall};
  color: ${Color.Success};
`;
