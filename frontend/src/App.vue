<script setup lang="ts">
import { useRouter } from 'vue-router';
import { api } from './api';
import { authState } from './auth';

const router = useRouter();

async function onLogout() {
  await api.logout();
  authState.admin = null;
  await router.push('/login');
}
</script>

<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <header v-if="authState.admin" class="border-b border-slate-800 bg-slate-900/90 backdrop-blur">
      <div class="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div class="flex items-center gap-6">
          <RouterLink to="/" class="font-mono text-sm font-bold tracking-wide text-amber-400">
            RAGEMP // OPS
          </RouterLink>
          <nav class="flex items-center gap-4 text-sm text-slate-300">
            <RouterLink to="/" active-class="text-amber-400 font-semibold" class="hover:text-white">
              Экономика
            </RouterLink>
            <RouterLink
              to="/players"
              active-class="text-amber-400 font-semibold"
              class="hover:text-white"
            >
              Игроки
            </RouterLink>
            <RouterLink
              to="/audit"
              active-class="text-amber-400 font-semibold"
              class="hover:text-white"
            >
              Аудит
            </RouterLink>
            <RouterLink
              to="/alerts"
              active-class="text-amber-400 font-semibold"
              class="hover:text-white"
            >
              Античит
            </RouterLink>
          </nav>
        </div>
        <div class="flex items-center gap-3 text-xs">
          <span class="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono">
            {{ authState.admin.login }} · lvl {{ authState.admin.adminLevel }}
          </span>
          <button
            type="button"
            class="rounded border border-slate-700 px-3 py-1 text-slate-300 hover:border-amber-400 hover:text-amber-400"
            @click="onLogout"
          >
            Выход
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <RouterView />
    </main>
  </div>
</template>
