<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, formatMoney, type PlayerSummary } from '../api';

const query = ref('');
const items = ref<PlayerSummary[]>([]);
const total = ref(0);
const loading = ref(false);
const error = ref('');

async function search() {
  loading.value = true;
  error.value = '';
  try {
    const res = await api.players(query.value);
    items.value = res.items;
    total.value = res.total;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Ошибка поиска';
  } finally {
    loading.value = false;
  }
}

onMounted(() => void search());
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Игроки</h1>
        <p class="text-sm text-slate-400">
          Поиск по логину, имени персонажа, Discord или ID ({{ total }})
        </p>
      </div>
      <form class="flex gap-2" @submit.prevent="search">
        <input
          v-model="query"
          type="search"
          placeholder="Логин, имя или ID..."
          class="w-64 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm focus:border-amber-400 focus:outline-none"
        />
        <button
          type="submit"
          class="rounded-lg bg-amber-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-300"
        >
          Найти
        </button>
      </form>
    </div>

    <p
      v-if="error"
      class="rounded border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300"
    >
      {{ error }}
    </p>

    <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-slate-800 bg-slate-950/60 font-mono text-xs text-slate-400">
          <tr>
            <th class="px-4 py-3">ID</th>
            <th class="px-4 py-3">Логин</th>
            <th class="px-4 py-3">Персонаж</th>
            <th class="px-4 py-3">Наличные / Банк</th>
            <th class="px-4 py-3">Статус</th>
            <th class="px-4 py-3" />
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800">
          <tr v-if="loading">
            <td colspan="6" class="px-4 py-6 text-center text-slate-400">Загрузка...</td>
          </tr>
          <tr v-else-if="items.length === 0">
            <td colspan="6" class="px-4 py-6 text-center text-slate-400">Игроки не найдены</td>
          </tr>
          <tr v-for="p in items" :key="p.accountId" class="hover:bg-slate-800/40">
            <td class="px-4 py-3 font-mono text-xs text-slate-400">#{{ p.accountId }}</td>
            <td class="px-4 py-3 font-medium">
              {{ p.login }}
              <span
                v-if="p.adminLevel > 0"
                class="ml-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-xs text-amber-300"
              >
                lvl {{ p.adminLevel }}
              </span>
            </td>
            <td class="px-4 py-3">
              {{ p.character ? `${p.character.firstName} ${p.character.lastName}` : '—' }}
            </td>
            <td class="px-4 py-3 font-mono text-xs">
              {{
                p.character
                  ? `${formatMoney(p.character.cash)} / ${formatMoney(p.character.bank)}`
                  : '—'
              }}
            </td>
            <td class="px-4 py-3 text-xs">
              <span v-if="p.activeBan" class="rounded bg-rose-500/20 px-2 py-0.5 text-rose-300"
                >БАН</span
              >
              <span
                v-else-if="p.activeJail"
                class="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300"
              >
                ТЮРЬМА
              </span>
              <span v-else class="text-slate-400">активен</span>
            </td>
            <td class="px-4 py-3 text-right">
              <RouterLink :to="`/players/${p.accountId}`" class="text-teal-300 hover:underline">
                Карточка →
              </RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
