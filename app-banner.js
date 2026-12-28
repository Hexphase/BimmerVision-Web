// Keep the regular Mobile link available on every platform, even without JavaScript.
(() => {
  const platform = navigator.userAgentData?.platform;
  const android = platform === 'Android' || /\bAndroid\b/i.test(navigator.userAgent);
  // iPadOS can request the desktop site and identify itself as Macintosh.
  const apple = /^(iOS|iPadOS|macOS)$/i.test(platform) || /\b(iPhone|iPad|Macintosh)\b/i.test(navigator.userAgent);
  if (!android && !apple) return;
  if (android && document.querySelector('#android-beta')) return;

  const app = android ? {
    key: 'bimmervision.androidBetaDismissed',
    label: 'Android beta',
    devices: 'Android 10+',
    store: 'Google Play',
    action: 'Join beta',
    href: 'mobile/index.html#android-beta'
  } : {
    key: 'bimmervision.appStoreDismissed',
    label: 'App Store',
    devices: 'iPhone &amp; iPad',
    store: 'App Store',
    action: 'Get iOS app',
    href: 'https://apps.apple.com/app/id6839821631'
  };
  const dismissed = () => {
    try { return sessionStorage.getItem(app.key) === '1'; }
    catch { return false; }
  };
  if (dismissed()) return;

  const base = document.currentScript.src;
  const banner = document.createElement('section');
  banner.className = 'app-banner';
  banner.setAttribute('aria-label', app.label);
  banner.innerHTML = `
    <div class="wrap">
      <a>
        <img width="42" height="42" alt="">
        <span><strong>BimmerVision</strong>${app.devices}<span> · ${app.store}</span></span>
        <b>${app.action} <span aria-hidden="true">→</span></b>
      </a>
      <button type="button" aria-label="Dismiss ${app.label} banner">×</button>
    </div>`;
  banner.querySelector('a').href = new URL(app.href, base);
  banner.querySelector('img').src = new URL('mobile/app-icon.png', base);
  banner.querySelector('button').addEventListener('click', () => {
    banner.remove();
    try { sessionStorage.setItem(app.key, '1'); }
    catch { /* Dismiss for this page when storage is unavailable. */ }
    document.querySelector('.mast .logo').focus({ preventScroll: true });
  });
  document.querySelector('.mast').before(banner);
  // A page restored from the back/forward cache may predate dismissal.
  window.addEventListener('pageshow', event => {
    if (event.persisted && dismissed()) banner.remove();
  });
})();
