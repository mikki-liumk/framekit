import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initInstallPrompt } from './core/pwa';
import './styles.css';

initInstallPrompt();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

function showUpdateToast() {
  if (document.getElementById('fk-update')) return;
  const box = document.createElement('div');
  box.id = 'fk-update';
  box.innerHTML =
    '<span>有新版本，刷新后生效</span><button type="button">刷新</button><button type="button" class="x" aria-label="稍后">×</button>';
  box.querySelector('button')!.addEventListener('click', () => location.reload());
  box.querySelector('.x')!.addEventListener('click', () => box.remove());
  document.body.appendChild(box);
}

// 生产构建才注册 Service Worker，避免开发时缓存干扰热更新
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`/sw.js?v=${__BUILD__}`)
      .then((reg) => {
        // 新版本装好但页面还归旧 SW 管时，提示刷新，避免新旧资源混用
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          next?.addEventListener('statechange', () => {
            if (next.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast();
          });
        });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update();
        });
      })
      .catch(() => {
        /* 注册失败不影响正常使用 */
      });
  });
}
