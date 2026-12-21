'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api';

/**
 * Permission checks for the UI. The same query key the dashboard shell uses, so
 * this reads the already-fetched profile instead of asking again.
 *
 * Hiding an action is a courtesy, not a security control: the API still checks
 * every permission on every request.
 */
export function useCan() {
  const { data } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch<any>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  });
  const perms: string[] = data?.permissions || [];
  return (perm: string | string[]): boolean => {
    if (!perms.length) return false;
    const need = Array.isArray(perm) ? perm : [perm];
    return need.every((p) => perms.includes(p));
  };
}
