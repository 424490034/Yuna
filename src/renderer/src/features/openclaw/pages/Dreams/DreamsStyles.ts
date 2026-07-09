import styled, { css } from 'styled-components';
import { cardEnter, gradientShift } from '../../styles/animations';

const interactiveCard = css`
  position: relative;
  overflow: hidden;
  transition:
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out),
    border-color var(--duration-normal) var(--ease-smooth);

  &::before {
    content: '';
    position: absolute;
    top: -20%;
    right: -10%;
    width: 60%;
    height: 80%;
    background: radial-gradient(
      ellipse at center,
      hsl(var(--primary) / 0.08) 0%,
      transparent 70%
    );
    pointer-events: none;
    opacity: 0;
    transition: opacity var(--duration-normal) var(--ease-smooth);
    border-radius: inherit;
  }

  &:hover {
    transform: translateY(-3px);
    box-shadow: var(--shadow-hover);
    border-color: hsl(var(--primary) / 0.2);

    &::before {
      opacity: 1;
    }
  }
`;

export const PageContainer = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin: -1.5rem;
  height: 100%;
  min-height: 600px;
  overflow: hidden;
  background: hsl(var(--background));
`;

export const ContentWrapper = styled.div`
  position: relative;
  width: 100%;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 2.5rem;
  padding-top: 4rem;
  z-index: 1;
`;

export const HeaderSection = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  margin-bottom: 3rem;
  flex-shrink: 0;
  gap: 1rem;

  @media (min-width: 768px) {
    flex-direction: row;
    align-items: flex-start;
    justify-content: space-between;
  }
`;

export const MainTitle = styled.h1`
  position: relative;
  font-size: 3rem;
  color: hsl(var(--foreground));
  margin-bottom: 0.75rem;
  font-weight: 400;
  letter-spacing: -0.025em;
  font-family: Georgia, Cambria, 'Times New Roman', Times, serif;
  background: var(--gradient-primary);
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-size: 200% 200%;
  animation: ${gradientShift} 4s ease infinite;
  text-wrap: balance;

  @media (min-width: 768px) {
    font-size: 3.75rem;
  }
`;

export const SubTitle = styled.p`
  position: relative;
  margin: 0;
  color: hsl(var(--muted-foreground));
  font-size: 17px;
  font-weight: 500;
  line-height: 1.6;
`;

export const HeaderActions = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.75rem;

  @media (min-width: 768px) {
    margin-top: 0.5rem;
  }
`;

export const ContentScrollArea = styled.div`
  flex: 1;
  overflow-y: auto;
  padding-right: 0.5rem;
  padding-bottom: 2.5rem;
  min-height: 0;
  margin-right: -0.5rem;
`;

export const GatewayWarning = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 2px solid hsl(var(--warning));
  background: hsl(var(--warning) / 0.25);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: hsl(var(--warning));
  box-shadow: 0 0 25px hsl(var(--warning) / 0.4);
  overflow: hidden;

  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 4px;
    background: hsl(var(--warning));
    box-shadow: 0 0 15px hsl(var(--warning));
  }

  svg {
    color: hsl(var(--warning));
    font-size: 20px;
    flex-shrink: 0;
  }

  span {
    color: hsl(var(--warning));
    font-size: 0.875rem;
    font-weight: 500;
  }
`;

export const ErrorAlert = styled.div`
  position: relative;
  margin-bottom: 2rem;
  padding: 1rem;
  border-radius: 0.75rem;
  border: 1px solid hsl(var(--destructive) / 0.4);
  background: linear-gradient(
    135deg,
    hsl(var(--destructive) / 0.1) 0%,
    hsl(var(--destructive) / 0.05) 100%
  );
  display: flex;
  align-items: center;
  gap: 0.75rem;
  color: hsl(var(--destructive));
  box-shadow: 0 0 20px hsl(var(--destructive) / 0.15);
  overflow: hidden;

  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 3px;
    background: hsl(var(--destructive));
    box-shadow: 0 0 10px hsl(var(--destructive));
  }

  svg {
    color: hsl(var(--destructive));
    font-size: 20px;
    flex-shrink: 0;
  }

  span {
    color: hsl(var(--destructive));
    font-size: 0.875rem;
    font-weight: 500;
  }
`;

export const ToggleCard = styled.div`
  ${interactiveCard};
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 110px;
  margin-bottom: 2rem;
  padding: 1.25rem;
  border-radius: 1.5rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: var(--gradient-card);
  animation: ${cardEnter} 0.35s var(--ease-out);
`;

export const ToggleContent = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 1rem;
  min-width: 0;
  z-index: 1;

  svg {
    font-size: 24px;
    color: hsl(var(--primary));
    flex-shrink: 0;
  }
`;

export const ToggleMeta = styled.p`
  position: relative;
  margin: 0;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
  line-height: 1.6;
  z-index: 1;
`;

export const SectionTitle = styled.h2`
  position: relative;
  margin: 0;
  color: hsl(var(--foreground));
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-wrap: balance;
`;

export const StatsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin-bottom: 2rem;

  @media (min-width: 768px) {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
`;

export const StatCard = styled.div`
  ${interactiveCard};
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 130px;
  padding: 1.25rem;
  border-radius: 1.5rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: var(--gradient-card);
  animation: ${cardEnter} 0.35s var(--ease-out);
`;

export const StatValue = styled.div`
  position: relative;
  color: hsl(var(--foreground));
  font-size: 2.25rem;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  z-index: 1;
`;

export const StatLabel = styled.div`
  position: relative;
  margin-top: 0.75rem;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
  font-weight: 500;
  z-index: 1;
`;

export const SectionGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr;
  gap: 1rem;
  margin-bottom: 1rem;

  @media (min-width: 1100px) {
    grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
  }
`;

export const DiaryCard = styled.section`
  ${interactiveCard};
  display: flex;
  flex-direction: column;
  gap: 1rem;
  min-width: 0;
  padding: 1.25rem;
  border-radius: 1.5rem;
  border: 1px solid hsl(var(--border) / 0.3);
  background: var(--gradient-card);
  animation: ${cardEnter} 0.35s var(--ease-out);
`;

export const DiaryHeader = styled.div`
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  z-index: 1;

  svg {
    color: hsl(var(--primary));
    font-size: 20px;
    flex-shrink: 0;
  }
`;

export const DiaryMeta = styled.p`
  margin: 0.35rem 0 0;
  color: hsl(var(--muted-foreground));
  font-size: 13px;
  line-height: 1.5;
`;

export const DiaryContent = styled.div`
  position: relative;
  margin: 0;
  color: hsl(var(--foreground));
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  z-index: 1;

  p {
    margin: 0 0 0.5rem;
  }

  p:last-child {
    margin-bottom: 0;
  }
`;

export const PhaseBadge = styled.span<{ $enabled: boolean }>`
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  border-radius: 999px;
  padding: 0.35rem 0.75rem;
  background: ${({ $enabled }) => ($enabled ? 'hsl(var(--primary) / 0.12)' : 'hsl(var(--muted) / 0.8)')};
  color: ${({ $enabled }) => ($enabled ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))')};
  font-size: 12px;
  font-weight: 600;
  z-index: 1;
`;

export const ActionGrid = styled.div`
  position: relative;
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  z-index: 1;
`;
