import { api, getToken } from './api.js';

export const store = {
  meta: null,
  user: null,
  activeGame: null,

  async loadMeta(force = false) {
    if (this.meta && !force) return this.meta;
    this.meta = await api.get('/meta');
    return this.meta;
  },

  async loadMe() {
    if (!getToken()) {
      this.user = null;
      this.activeGame = null;
      return null;
    }
    const res = await api.get('/auth/me');
    this.user = res.user;
    this.activeGame = res.activeGame;
    return res.user;
  },

  setUser(user) {
    this.user = user;
  },

  clear() {
    this.user = null;
    this.activeGame = null;
  },
};
