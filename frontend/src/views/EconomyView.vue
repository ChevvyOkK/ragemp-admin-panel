<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api, formatMoney, type EconomyOverview } from '../api';

const hours = ref(24);
const data = ref<EconomyOverview | null>(null);
const error = ref('');
const loading = ref(true);

const maxFlow = computed(() => {
  if (!data.value?.flowsByReason.length) return 1;
  return Math.max(
    1,
    ...data.value.flowsByReason.map((f) => Math.max(f.totalInflow, f.totalOutflow)),
  );
});

async function load(windowHours = hours.value) {
  hours.value = windowHours;
  loading.value = true;
  error.value = '';
  try {
    data.value = await api.economy(windowHours);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не удалось загрузить экономику';
  } finally {
    loading.value = false;
  }
}

onMounted(() => void load(24));
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">Экономика сервера</h1>
        <p class="text-sm text-slate-400">Денежная масса, источники прихода и сверка журнала</p>
      </div>
      <div class="flex gap-2">
        <button
          v-for="opt in [
            { label: '24 ч', value: 24 },
            { label: '7 дн', value: 168 },
            { label: '30 дн', value: 720 },
          ]"
          :key="opt.value"
          type="button"
          :class="[
            'rounded-lg border px-3 py-1.5 font-mono text-xs',
            hours === opt.value
              ? 'border-amber-400 bg-amber-400/15 text-amber-300'
              : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white',
          ]"
          @click="load(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <p
      v-if="error"
      class="rounded border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-300"
    >
      {{ error }}
    </p>

    <div v-else-if="loading" class="text-sm text-slate-400">Загрузка метрик...</div>

    <template v-else-if="data">
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p class="text-xs text-slate-400">Общая денежная масса</p>
          <p class="mt-2 font-mono text-2xl font-bold text-amber-400">
            {{ formatMoney(data.supply.totalSupply) }}
          </p>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p class="text-xs text-slate-400">Наличные (cash)</p>
          <p class="mt-2 font-mono text-2xl font-bold">{{ formatMoney(data.supply.totalCash) }}</p>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p class="text-xs text-slate-400">Банк (bank)</p>
          <p class="mt-2 font-mono text-2xl font-bold">{{ formatMoney(data.supply.totalBank) }}</p>
        </div>
        <div class="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p class="text-xs text-slate-400">Сверка журнала (ledger)</p>
          <p
            :class="[
              'mt-2 font-mono text-2xl font-bold',
              data.anomalies.ledgerMismatches.length === 0 ? 'text-emerald-400' : 'text-rose-400',
            ]"
          >
            {{
              data.anomalies.ledgerMismatches.length === 0
                ? 'OK · 0 расхождений'
                : `${data.anomalies.ledgerMismatches.length} расхождений`
            }}
          </p>
        </div>
      </div>

      <div class="grid gap-6 lg:grid-cols-2">
        <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 class="text-base font-semibold">Движение денег по причинам</h2>
          <div v-if="data.flowsByReason.length === 0" class="mt-4 text-sm text-slate-400">
            Нет операций за выбранный период.
          </div>
          <div v-else class="mt-4 space-y-3">
            <div v-for="flow in data.flowsByReason" :key="flow.reason" class="space-y-1">
              <div class="flex justify-between font-mono text-xs">
                <span class="text-slate-200">{{ flow.reason }} ({{ flow.txCount }})</span>
                <span class="text-emerald-400">+{{ formatMoney(flow.totalInflow) }}</span>
              </div>
              <div class="h-2 overflow-hidden rounded bg-slate-800">
                <div
                  class="h-full bg-emerald-400"
                  :style="{ width: `${Math.round((flow.totalInflow / maxFlow) * 100)}%` }"
                />
              </div>
            </div>
          </div>
        </section>

        <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 class="text-base font-semibold">Топ доходов за период</h2>
          <div v-if="data.topEarners.length === 0" class="mt-4 text-sm text-slate-400">
            Пока нет доходов.
          </div>
          <ul v-else class="mt-4 divide-y divide-slate-800 text-sm">
            <li
              v-for="earner in data.topEarners"
              :key="earner.characterId"
              class="flex items-center justify-between py-2.5"
            >
              <RouterLink
                :to="`/players/${earner.accountId}`"
                class="font-medium text-teal-300 hover:underline"
              >
                {{ earner.fullName }}
              </RouterLink>
              <span class="font-mono text-amber-300">+{{ formatMoney(earner.income) }}</span>
            </li>
          </ul>
        </section>
      </div>

      <section
        v-if="data.anomalies.ledgerMismatches.length || data.anomalies.incomeSpikes.length"
        class="rounded-xl border border-rose-500/40 bg-rose-950/20 p-5"
      >
        <h2 class="text-base font-semibold text-rose-300">Обнаруженные аномалии</h2>
        <div class="mt-3 space-y-2 text-sm">
          <p v-for="m in data.anomalies.ledgerMismatches" :key="`${m.characterId}-${m.kind}`">
            Несовпадение баланса ({{ m.kind }}) у <b>{{ m.fullName }}</b>: баланс
            {{ formatMoney(m.balance) }}, сумма журнала {{ formatMoney(m.ledger) }}.
          </p>
          <p v-for="s in data.anomalies.incomeSpikes" :key="s.characterId">
            Резкий приток у <b>{{ s.fullName }}</b>: +{{ formatMoney(s.income) }} (порог
            {{ formatMoney(s.threshold) }}).
          </p>
        </div>
      </section>
    </template>
  </div>
</template>
