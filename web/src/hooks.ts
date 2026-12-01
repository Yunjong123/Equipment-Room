import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ClubSettings } from '../../shared/types.ts';
import { request } from './api';

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: ({ signal }) => request<ClubSettings>('/settings', { signal }),
    staleTime: 30_000
  });
}

export function useUnsaved(dirty: boolean) {
  const blocker = useBlocker(dirty);
  useEffect(
    () => {
      if (blocker.state === 'blocked') {
        if (window.confirm('Leave this page and discard unsaved changes?')) blocker.proceed();
        else blocker.reset();
      }
    },
    [blocker]
  );
  useEffect(
    () => {
      if (!dirty) return;
      const warn = (event: BeforeUnloadEvent) => {
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
    },
    [dirty]
  );
}
