<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, formatDateTime, type AnticheatAlertRecord } from '../api';

const items = ref<AnticheatAlertRecord[]>([]);
const loading = ref(true);

onMounted(async () => {
  try {
    const res = await api.alerts();
    items.value = res.items;
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-2xl font-bold">Алерты античита</h1>
      <p class="text-sm text-slate-400">Срабатывания серверного античита и сверки журнала</p>
    </div>

    <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-slate-800 bg-slate-950/60 font-mono text-xs text-slate-400">
          <tr>
            <th class="px-4 py-3">Время</th>
            <th class="px-4 py-3">Игрок</th>
            <th class="px-4 py-3">Тип</th>
            <th class="px-4 py-3">Детали</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800">
          <tr v-if="loading">
            <td colspan="4" class="px-4 py-6 text-center text-slate-400">Загрузка...</td>
          </tr>
          <tr v-else-if="items.length === 0">
            <td colspan="4" class="px-4 py-6 text-center text-slate-400">Алертов нет</td>
          </tr>
          <tr v-for="a in items" :key="a.id">
            <td class="px-4 py-3 font-mono text-xs text-slate-400">
              {{ formatDateTime(a.createdAt) }}
            </td>
            <td class="px-4 py-3 font-medium">{{ a.playerName }}</td>
            <td class="px-4 py-3 font-mono text-xs text-rose-300">{{ a.type }}</td>
            <td class="px-4 py-3 font-mono text-xs text-slate-400">
              {{ JSON.stringify(a.details) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
