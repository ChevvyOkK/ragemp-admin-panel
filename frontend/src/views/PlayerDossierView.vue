<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api, formatDateTime, formatMoney, type PlayerDossier } from '../api';
import { authState } from '../auth';

const route = useRoute();
const accountId = computed(() => Number(route.params.id));
const dossier = ref<PlayerDossier | null>(null);
const loading = ref(true);
const error = ref('');
const notice = ref('');

const reason = ref('');
const banHours = ref(24);
const jailMinutes = ref(30);
const moneyKind = ref<'cash' | 'bank'>('bank');
const moneyAmount = ref(1000);

async function load() {
  loading.value = true;
  error.value = '';
  try {
    dossier.value = await api.playerDossier(accountId.value);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Не удалось загрузить игрока';
  } finally {
    loading.value = false;
  }
}

async function runAction(fn: () => Promise<string>) {
  notice.value = '';
  error.value = '';
  try {
    notice.value = await fn();
    reason.value = '';
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Ошибка операции';
  }
}

const adminLevel = computed(() => authState.admin?.adminLevel ?? 0);

onMounted(() => void load());
</script>

<template>
  <div class="space-y-6">
    <RouterLink to="/players" class="text-xs font-mono text-slate-400 hover:text-amber-400">
      ← К списку игроков
    </RouterLink>

    <p v-if="loading" class="text-sm text-slate-400">Загрузка карточки...</p>
    <p
      v-if="error"
      class="rounded border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="rounded border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-300"
    >
      {{ notice }}
    </p>

    <template v-if="dossier">
      <div
        class="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-6"
      >
        <div>
          <p class="font-mono text-xs text-slate-400">Account #{{ dossier.accountId }}</p>
          <h1 class="mt-1 text-2xl font-bold">
            {{
              dossier.character
                ? `${dossier.character.firstName} ${dossier.character.lastName}`
                : dossier.login
            }}
          </h1>
          <p class="mt-1 text-sm text-slate-400">
            Логин: <span class="text-slate-200">{{ dossier.login }}</span>
            <span v-if="dossier.discordTag"> · Discord: {{ dossier.discordTag }}</span>
          </p>
        </div>
        <div v-if="dossier.character" class="flex gap-6 font-mono">
          <div>
            <p class="text-xs text-slate-400">Наличные</p>
            <p class="text-lg font-bold text-amber-400">
              {{ formatMoney(dossier.character.cash) }}
            </p>
          </div>
          <div>
            <p class="text-xs text-slate-400">Банк</p>
            <p class="text-lg font-bold text-teal-300">{{ formatMoney(dossier.character.bank) }}</p>
          </div>
          <div>
            <p class="text-xs text-slate-400">HP</p>
            <p class="text-lg font-bold">{{ dossier.character.health }}</p>
          </div>
        </div>
      </div>

      <section class="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-4">
        <h2 class="text-base font-semibold">Управление и санкции</h2>
        <div class="grid gap-3 md:grid-cols-2">
          <input
            v-model="reason"
            type="text"
            placeholder="Причина (для kick / jail / ban)"
            class="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
          />
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              class="rounded-lg border border-slate-700 px-3 py-2 text-xs font-semibold hover:border-amber-400"
              @click="
                runAction(async () => {
                  const res = await api.kick(dossier!.accountId, reason || 'Кик из админ-панели');
                  return `Кик записан в аудит (RabbitMQ: ${res.queuedToGame ? 'отправлено' : 'офлайн'})`;
                })
              "
            >
              Kick (lvl 1)
            </button>
            <button
              type="button"
              class="rounded-lg border border-amber-500/50 px-3 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/10"
              @click="
                runAction(async () => {
                  const res = await api.jail(
                    dossier!.accountId,
                    jailMinutes,
                    reason || 'Тюрьма из админ-панели',
                  );
                  return `Тюрьма ${jailMinutes} мин (RabbitMQ: ${res.queuedToGame ? 'отправлено' : 'офлайн'})`;
                })
              "
            >
              Jail {{ jailMinutes }}m
            </button>
            <button
              v-if="dossier.activeJail"
              type="button"
              class="rounded-lg border border-emerald-500/50 px-3 py-2 text-xs font-semibold text-emerald-300"
              @click="
                runAction(async () => {
                  const res = await api.unjail(dossier!.accountId);
                  return `Игрок освобождён (RabbitMQ: ${res.queuedToGame ? 'отправлено' : 'офлайн'})`;
                })
              "
            >
              Unjail
            </button>
            <button
              v-if="adminLevel >= 2"
              type="button"
              class="rounded-lg border border-rose-500/50 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/10"
              @click="
                runAction(async () => {
                  const res = await api.ban(
                    dossier!.accountId,
                    banHours,
                    reason || 'Бан из админ-панели',
                  );
                  return `Бан #${res.banId} выдан (RabbitMQ: ${res.queuedToGame ? 'отправлено' : 'офлайн'})`;
                })
              "
            >
              Ban {{ banHours === 0 ? '∞' : `${banHours}h` }} (lvl 2)
            </button>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-3 text-xs">
          <label class="flex items-center gap-2 text-slate-400">
            Тюрьма (мин):
            <input
              v-model.number="jailMinutes"
              type="number"
              min="1"
              max="1440"
              class="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
          <label class="flex items-center gap-2 text-slate-400">
            Бан (ч, 0=навсегда):
            <input
              v-model.number="banHours"
              type="number"
              min="0"
              class="w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
          </label>
          <template v-if="adminLevel >= 3 && dossier.character">
            <select
              v-model="moneyKind"
              class="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            >
              <option value="bank">Банк</option>
              <option value="cash">Наличные</option>
            </select>
            <input
              v-model.number="moneyAmount"
              type="number"
              min="1"
              class="w-28 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
            />
            <button
              type="button"
              class="rounded bg-teal-400 px-3 py-1 font-semibold text-slate-950 hover:bg-teal-300"
              @click="
                runAction(async () => {
                  const res = await api.giveMoney(dossier!.accountId, moneyKind, moneyAmount);
                  return `Выдано ${formatMoney(moneyAmount)}. Баланс: cash=${formatMoney(res.balance.cash)}, bank=${formatMoney(res.balance.bank)}`;
                })
              "
            >
              Выдать деньги (lvl 3)
            </button>
          </template>
        </div>
      </section>

      <section class="rounded-xl border border-slate-800 bg-slate-900 p-5 space-y-3">
        <h2 class="text-base font-semibold">Наказания и алерты</h2>
        <div class="flex flex-wrap gap-2 text-xs" data-testid="punishment-status">
          <span
            v-if="dossier.activeBan"
            class="rounded bg-rose-500/20 px-2 py-1 text-rose-300"
            data-testid="active-ban"
          >
            БАН: {{ dossier.activeBan.reason }} ·
            {{
              dossier.activeBan.expiresAt
                ? `до ${formatDateTime(dossier.activeBan.expiresAt)}`
                : 'навсегда'
            }}
          </span>
          <span v-if="dossier.activeJail" class="rounded bg-amber-500/20 px-2 py-1 text-amber-300">
            ТЮРЬМА: {{ dossier.activeJail.reason }} · осталось
            {{ Math.ceil(dossier.activeJail.remainingSeconds / 60) }} мин
          </span>
          <span v-if="!dossier.activeBan && !dossier.activeJail" class="text-slate-400">
            Активных наказаний нет
          </span>
        </div>
        <ul v-if="dossier.bans.length || dossier.jails.length" class="space-y-1 text-xs font-mono">
          <li v-for="b in dossier.bans" :key="`ban-${b.id}`" class="text-slate-300">
            Бан #{{ b.id }} · {{ b.reason }} · {{ b.adminLogin ?? '—' }} ·
            {{ formatDateTime(b.createdAt) }}
          </li>
          <li v-for="j in dossier.jails" :key="`jail-${j.id}`" class="text-slate-300">
            Тюрьма #{{ j.id }} · {{ j.minutes }} мин · {{ j.reason }} · {{ j.adminLogin ?? '—' }}
          </li>
        </ul>
        <ul v-if="dossier.alerts.length" class="space-y-1 text-xs font-mono text-slate-400">
          <li v-for="a in dossier.alerts" :key="`alert-${a.id}`">
            Античит · {{ a.type }} · {{ formatDateTime(a.createdAt) }}
          </li>
        </ul>
      </section>

      <div class="grid gap-6 lg:grid-cols-2">
        <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 class="text-base font-semibold">Инвентарь ({{ dossier.inventory.length }}/20)</h2>
          <div v-if="dossier.inventory.length === 0" class="mt-3 text-sm text-slate-400">Пусто</div>
          <ul v-else class="mt-3 grid grid-cols-2 gap-2 text-xs font-mono">
            <li
              v-for="item in dossier.inventory"
              :key="item.slot"
              class="flex justify-between rounded border border-slate-800 bg-slate-950 px-3 py-2"
            >
              <span>[{{ item.slot }}] {{ item.itemKey }}</span>
              <span class="text-amber-400">x{{ item.quantity }}</span>
            </li>
          </ul>
        </section>

        <section class="rounded-xl border border-slate-800 bg-slate-900 p-5">
          <h2 class="text-base font-semibold">Последние операции по счёту</h2>
          <div v-if="dossier.transactions.length === 0" class="mt-3 text-sm text-slate-400">
            Нет операций
          </div>
          <ul v-else class="mt-3 divide-y divide-slate-800 text-xs">
            <li
              v-for="tx in dossier.transactions.slice(0, 10)"
              :key="tx.id"
              class="flex justify-between py-2"
            >
              <span>
                <span class="font-mono text-slate-300">{{ tx.reason }}</span>
                <span class="ml-2 text-slate-500"
                  >{{ tx.kind }} · {{ formatDateTime(tx.createdAt) }}</span
                >
              </span>
              <span
                :class="tx.amount >= 0 ? 'font-mono text-emerald-400' : 'font-mono text-rose-400'"
              >
                {{ tx.amount >= 0 ? '+' : '' }}{{ formatMoney(tx.amount) }}
              </span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </div>
</template>
