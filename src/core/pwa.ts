/** 是否已经在独立窗口（装到桌面后）打开 */
export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export const INSTALL_HIDE_UNTIL = 'fk-install-hide-until';
/** 「以后再说」只安静 7 天，之后再次提醒；永久关闭留给浏览器自己的设置 */
export const INSTALL_SNOOZE_DAYS = 7;

export function installHintSnoozed(): boolean {
  const until = Number(localStorage.getItem(INSTALL_HIDE_UNTIL) || 0);
  return Date.now() < until;
}

export function snoozeInstallHint(): void {
  localStorage.setItem(INSTALL_HIDE_UNTIL, String(Date.now() + INSTALL_SNOOZE_DAYS * 86400000));
}
