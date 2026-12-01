<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import { authState } from '../auth';

const router = useRouter();
const login = ref('');
const password = ref('');
const error = ref('');
const loading = ref(false);

async function onSubmit() {
  error.value = '';
  loading.value = true;
  try {
    const res = await api.login(login.value.trim(), password.value);
    authState.admin = res.admin;
    authState.checked = true;
    await router.push('/');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Ошибка входа';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div
    class="mx-auto mt-16 max-w-md rounded-xl border border-slate-800 bg-slate-900 p-8 shadow-2xl"
  >
    <p class="font-mono text-xs uppercase tracking-widest text-amber-400">RAGE MP Admin Panel</p>
    <h1 class="mt-2 text-2xl font-bold">Вход администратора</h1>
    <p class="mt-1 text-sm text-slate-400">Доступ разрешён аккаунтам с уровнем admin_level ≥ 1.</p>

    <form class="mt-6 space-y-4" @submit.prevent="onSubmit">
      <div>
        <label class="block text-xs font-medium text-slate-300" for="login">Логин</label>
        <input
          id="login"
          v-model="login"
          type="text"
          required
          autocomplete="username"
          class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
        />
      </div>

      <div>
        <label class="block text-xs font-medium text-slate-300" for="password">Пароль</label>
        <input
          id="password"
          v-model="password"
          type="password"
          required
          autocomplete="current-password"
          class="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
        />
      </div>

      <p
        v-if="error"
        class="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-300"
      >
        {{ error }}
      </p>

      <button
        type="submit"
        :disabled="loading"
        class="w-full rounded-lg bg-amber-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
      >
        {{ loading ? 'Проверка...' : 'Войти' }}
      </button>
    </form>
  </div>
</template>
