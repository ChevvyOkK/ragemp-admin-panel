<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api, formatDateTime, type AuditRecord } from '../api';

const actionFilter = ref('');
const items = ref<AuditRecord[]>([]);
const loading = ref(true);

async function load() {
  loading.value = true;
  try {
    const res = await api.audit(actionFilter.value);
    items.value = res.items;
  } finally {
    loading.value = false;
  }
}

onMounted(() => void load());
</script>

<template>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Аудит действий</h1>
        <p class="text-sm text-slate-400">Записывается в одной транзакции с изменениями в БД</p>
      </div>
      <select
        v-model="actionFilter"
        class="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm"
        @change="load"
      >
        <option value="">Все действия</option>
        <option value="kick">kick</option>
        <option value="ban">ban</option>
        <option value="jail">jail</option>
        <option value="unjail">unjail</option>
        <option value="givemoney">givemoney</option>
      </select>
    </div>

    <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
      <table class="w-full text-left text-sm">
        <thead class="border-b border-slate-800 bg-slate-950/60 font-mono text-xs text-slate-400">
          <tr>
            <th class="px-4 py-3">Время</th>
            <th class="px-4 py-3">Админ</th>
            <th class="px-4 py-3">Действие</th>
            <th class="px-4 py-3">Цель</th>
            <th class="px-4 py-3">Детали</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800">
          <tr v-if="loading">
            <td colspan="5" class="px-4 py-6 text-center text-slate-400">Загрузка...</td>
          </tr>
          <tr v-else-if="items.length === 0">
            <td colspan="5" class="px-4 py-6 text-center text-slate-400">Записей пока нет</td>
          </tr>
          <tr v-for="row in items" :key="row.id">
            <td class="px-4 py-3 font-mono text-xs text-slate-400">
              {{ formatDateTime(row.createdAt) }}
            </td>
            <td class="px-4 py-3 font-medium">{{ row.adminLogin }}</td>
            <td class="px-4 py-3 font-mono text-xs text-amber-300">{{ row.action }}</td>
            <td class="px-4 py-3">{{ row.targetLogin ?? '—' }}</td>
            <td class="px-4 py-3 font-mono text-xs text-slate-400">
              {{ JSON.stringify(row.details) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
