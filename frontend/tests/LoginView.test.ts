import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import LoginView from '../src/views/LoginView.vue';

describe('LoginView', () => {
  it('renders login form and submits credentials', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ admin: { accountId: 1, login: 'chief', adminLevel: 3 } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div>home</div>' } },
        { path: '/login', component: LoginView },
      ],
    });
    await router.push('/login');
    await router.isReady();

    const wrapper = mount(LoginView, { global: { plugins: [router] } });
    await wrapper.find('#login').setValue('chief');
    await wrapper.find('#password').setValue('secret');
    await wrapper.find('form').trigger('submit.prevent');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({ method: 'POST' }),
    );
    vi.unstubAllGlobals();
  });
});
