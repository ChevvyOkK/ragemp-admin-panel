import { createRouter, createWebHistory } from 'vue-router';
import { authState, refreshSession } from './auth';
import AlertsView from './views/AlertsView.vue';
import AuditView from './views/AuditView.vue';
import EconomyView from './views/EconomyView.vue';
import LoginView from './views/LoginView.vue';
import PlayerDossierView from './views/PlayerDossierView.vue';
import PlayersView from './views/PlayersView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: LoginView },
    { path: '/', name: 'economy', component: EconomyView, meta: { auth: true } },
    { path: '/players', name: 'players', component: PlayersView, meta: { auth: true } },
    { path: '/players/:id', name: 'player', component: PlayerDossierView, meta: { auth: true } },
    { path: '/audit', name: 'audit', component: AuditView, meta: { auth: true } },
    { path: '/alerts', name: 'alerts', component: AlertsView, meta: { auth: true } },
  ],
});

router.beforeEach(async (to) => {
  if (!authState.checked) {
    await refreshSession();
  }
  if (to.meta.auth && !authState.admin) {
    return { name: 'login' };
  }
  if (to.name === 'login' && authState.admin) {
    return { name: 'economy' };
  }
  return true;
});
