// Sign out, then go to /login with fresh data.
//
//   const logout = useLogout();
//   <button onclick={logout.logout} disabled={logout.loading}>Log out</button>
//
// `loading` is a reactive getter — read it as `logout.loading`, don't destructure it.

import { goto } from '$app/navigation';
import { toast } from 'svelte-sonner';

import { m } from '@/lib/i18n';

export function useLogout() {
  let loading = $state(false);

  async function logout() {
    if (loading) return;
    loading = true;
    try {
      const { authClient } = await import('@/lib/svelte/auth-client');
      const { error } = await authClient.signOut();
      if (error) throw error;
      // Leave for /login with fresh data.
      await goto('/login', { refreshAll: true });
    } catch {
      toast.error(m.auth_login_generic());
    } finally {
      loading = false;
    }
  }

  return {
    logout,
    get loading() {
      return loading;
    },
  };
}
