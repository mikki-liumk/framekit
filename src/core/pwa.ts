/** 是否已经在独立窗口（装到桌面后）打开 */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

type BipEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

/** Chrome/Edge/安卓浏览器给的安装事件，点顶栏按钮时直接调起系统确认 */
let bip: BipEvent | null = null;
let installed = false;

/** 在应用启动时调用一次，越早越好，避免漏掉 beforeinstallprompt */
export function initInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    bip = e as BipEvent;
  });
  window.addEventListener('appinstalled', () => {
    bip = null;
    installed = true;
    window.dispatchEvent(new Event('fk-installed'));
  });
}

export function isInstalled(): boolean {
  return installed || isStandalone();
}

export function isIOS(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** 有原生安装事件就弹系统确认；没有就返回 manual，由界面给出菜单步骤 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'manual'> {
  if (!bip) return 'manual';
  const ev = bip;
  bip = null;
  await ev.prompt();
  const choice = await ev.userChoice;
  return choice.outcome;
}

export function manualInstallTip(): string {
  return isIOS()
    ? '在 Safari 底部点分享按钮，选「添加到主屏幕」就能装到桌面。'
    : '在浏览器地址栏右侧点安装图标，或打开菜单选「安装应用 / 添加到主屏幕」。';
}
