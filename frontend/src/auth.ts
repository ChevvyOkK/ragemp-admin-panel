import { reactive } from 'vue';
import { api, type AdminPrincipal } from './api';

export const authState = reactive<{
  admin: AdminPrincipal | null;
  checked: boolean;
}>({
  admin: null,
  checked: false,
});

export async function refreshSession(): Promise<void> {
  try {
    const res = await api.me();
    authState.admin = res.admin;
  } catch {
    authState.admin = null;
  } finally {
    authState.checked = true;
  }
}
