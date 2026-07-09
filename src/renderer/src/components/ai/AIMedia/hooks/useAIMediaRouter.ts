import { useCallback, useState } from 'react';
import type { AIMediaRouteKey } from '../types';
import { useLatestStorageValue } from '../../../../hooks/useLatestStorageValue';

export const useAIMediaRouter = () => {
  const [persisted, setPersisted] = useLatestStorageValue<AIMediaRouteKey>(
    'ai-media:route',
  );
  const [route, setRoute] = useState<AIMediaRouteKey>(
    () => persisted || 'image',
  );

  const handleRouteChange = useCallback(
    (next: AIMediaRouteKey) => {
      setRoute(next);
      setPersisted(next);
    },
    [setPersisted],
  );

  return [{ route }, { setRoute: handleRouteChange }] as const;
};
