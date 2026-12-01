import { escapeHtml } from './api.js';

let toastRoot;
let modalHost;
let currentModal = null;

function ensureToastRoot() {
  if (!toastRoot) {
    toastRoot = document.getElementById('toast-root');
    if (!toastRoot) {
      toastRoot = document.createElement('div');
      toastRoot.id = 'toast-root';
      document.body.appendChild(toastRoot);
    }
  }
  return toastRoot;
}

export function toast(message, type = 'info', duration = 2600) {
  const root = ensureToastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const icon = type === 'success' ? '✅' : type === 'error' ? '⚠️' : type === 'event' ? '✨' : '💡';
  el.innerHTML = `<span class="toast-icon">${icon}</span><span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 280);
  }, duration);
  return el;
}

export function toastHtml(html, type = 'info', duration = 2800) {
  const root = ensureToastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type} toast-rich`;
  el.innerHTML = html;
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 280);
  }, duration);
  return el;
}

function ensureModalHost() {
  if (!modalHost) {
    modalHost = document.getElementById('modal-root');
    if (!modalHost) {
      modalHost = document.createElement('div');
      modalHost.id = 'modal-root';
      document.body.appendChild(modalHost);
    }
  }
  return modalHost;
}

export function openModal(content, { className = '', closable = true, onClose = null, wide = false } = {}) {
  closeModal(true);
  const host = ensureModalHost();
  const backdrop = document.createElement('div');
  backdrop.className = `modal-backdrop ${wide ? 'modal-wide' : ''} ${className}`;
  const card = document.createElement('div');
  card.className = 'modal-card';
  if (typeof content === 'string') card.innerHTML = content;
  else card.appendChild(content);
  backdrop.appendChild(card);
  host.appendChild(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));
  const close = (silent = false) => {
    if (!backdrop.isConnected) return;
    backdrop.classList.remove('open');
    setTimeout(() => {
      backdrop.remove();
      if (currentModal && currentModal.backdrop === backdrop) currentModal = null;
    }, 220);
    if (!silent && onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && closable) close();
  };
  if (closable) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    document.addEventListener('keydown', onKey);
  }
  currentModal = { backdrop, card, close };
  return { backdrop, card, close };
}

export function closeModal(silent = true) {
  if (!currentModal) return;
  currentModal.close(silent);
  currentModal = null;
}

export function confirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger = false, icon = '🤔' }) {
  return new Promise((resolve) => {
    const { card, close } = openModal(
      `<div class="confirm-modal">
        <div class="confirm-icon">${icon}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-role="cancel">${escapeHtml(cancelText)}</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-role="confirm">${escapeHtml(confirmText)}</button>
        </div>
      </div>`,
      { className: 'modal-small', onClose: () => resolve(false) }
    );
    card.querySelector('[data-role="cancel"]').onclick = () => {
      close(true);
      resolve(false);
    };
    card.querySelector('[data-role="confirm"]').onclick = () => {
      close(true);
      resolve(true);
    };
  });
}

export function loadingCard(text = '加载中…') {
  return `<div class="loading-card"><div class="spinner"></div><span>${escapeHtml(text)}</span></div>`;
}

export function emptyState(icon, title, subtitle = '', actionHtml = '') {
  return `<div class="empty-state">
    <div class="empty-icon">${icon}</div>
    <h3>${escapeHtml(title)}</h3>
    ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
    ${actionHtml}
  </div>`;
}

export function confetti({ count = 160, duration = 3200 } = {}) {
  let canvas = document.getElementById('confetti-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'confetti-canvas';
    document.body.appendChild(canvas);
  }
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.width = '100vw';
    canvas.style.height = '100vh';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const colors = ['#ff7a59', '#ffc93c', '#4f7cff', '#22c98b', '#a06bff', '#ff9fc4', '#69d2ff'];
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * window.innerWidth,
    y: -20 - Math.random() * window.innerHeight * 0.5,
    vx: (Math.random() - 0.5) * 2.2,
    vy: 2 + Math.random() * 4,
    size: 5 + Math.random() * 7,
    color: colors[Math.floor(Math.random() * colors.length)],
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.2,
    shape: Math.random() < 0.35 ? 'circle' : 'rect',
    life: 1,
  }));
  const start = performance.now();
  let raf;
  const tick = (now) => {
    const elapsed = now - start;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.045;
      p.vx *= 0.995;
      p.rot += p.vr;
      if (p.y > window.innerHeight + 30) {
        p.y = -20;
        p.x = Math.random() * window.innerWidth;
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = elapsed > duration ? Math.max(0, 1 - (elapsed - duration) / 800) : 1;
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      ctx.restore();
    }
    if (elapsed < duration + 900) raf = requestAnimationFrame(tick);
    else {
      cancelAnimationFrame(raf);
      canvas.remove();
    }
  };
  cancelAnimationFrame(canvas._raf);
  canvas._raf = requestAnimationFrame(tick);
  window.addEventListener('resize', resize, { once: true });
}

export function stars(n) {
  return '⭐'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
}
