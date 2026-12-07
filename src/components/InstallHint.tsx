import { useEffect, useState } from 'react';

type BipEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

const HIDE_KEY = 'fk-install-hide';

/** 首次访问提示装到桌面；已装或用户点过「以后再说」就不再出现 */
export default function InstallHint() {
  const [show, setShow] = useState(false);
  const [bip, setBip] = useState<BipEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if (isStandalone() || localStorage.getItem(HIDE_KEY) === '1') return;
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const onBip = (e: Event) => {
      e.preventDefault();
      setBip(e as BipEvent);
      setShow(true);
    };
    window.addEventListener('beforeinstallprompt', onBip);
    // 没有安装事件（iOS Safari、部分浏览器）时也给出手动步骤
    const timer = setTimeout(() => setShow(true), 900);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBip);
      clearTimeout(timer);
    };
  }, []);

  if (!show) return null;

  return (
    <div className="install-hint">
      <div className="install-icon" aria-hidden>
        <svg viewBox="0 0 32 32" width="26" height="26">
          <rect width="32" height="32" rx="8" fill="#E8A33D" />
          <path d="M12 9.5v13l10.5-6.5z" fill="#14120E" />
        </svg>
      </div>
      <div className="install-text">
        <b>装到桌面，像 App 一样用</b>
        <span>
          {ios
            ? '点 Safari 底部的分享按钮，选「添加到主屏幕」，之后离线也能打开。'
            : '点「安装」，或在浏览器菜单里选「安装应用 / 添加到主屏幕」，之后离线也能打开。'}
        </span>
      </div>
      <div className="install-actions">
        {bip && (
          <button
            className="btn primary small"
            onClick={async () => {
              await bip.prompt();
              setShow(false);
            }}
          >
            安装
          </button>
        )}
        <button
          className="btn ghost small"
          onClick={() => {
            localStorage.setItem(HIDE_KEY, '1');
            setShow(false);
          }}
        >
          以后再说
        </button>
      </div>
    </div>
  );
}
