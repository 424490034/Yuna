import React, { type ReactNode } from 'react';

interface ConversationTopBarPortalProps {
  children?: ReactNode;
}

export function ConversationTopBarPortal({ children }: ConversationTopBarPortalProps): React.ReactElement | null {
  return <>{children}</>;
}