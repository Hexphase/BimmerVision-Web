// Keep the regular Mobile link available on every platform, even without JavaScript.
(() => {
  if (navigator.userAgentData?.platform !== 'Android' && !/\bAndroid\b/i.test(navigator.userAgent)) return;

  const key = 'bimmervision.androidBetaDismissed';
  const dismissed = () => {
    try { return sessionStorage.getItem(key) === '1'; }
    catch { return false; }
  };
  if (dismissed()) return;

  const base = document.currentScript.src;
  const banner = document.createElement('section');
  banner.className = 'android-banner';
  banner.setAttribute('aria-label', 'Android beta');
  banner.innerHTML = `
    <div class="wrap">
      <a>
        <img width="42" height="42" alt="">
        <span><strong>BimmerVision</strong>Android 10+<span> · Google Play</span></span>
        <b>Join beta <span aria-hidden="true">→</span></b>
      </a>
      <button type="button" aria-label="Dismiss Android beta banner">×</button>
    </div>`;
  banner.querySelector('a').href = new URL('mobile/index.html#android-beta', base);
  banner.querySelector('img').src = new URL('mobile/app-icon.png', base);
  banner.querySelector('button').addEventListener('click', () => {
    banner.remove();
    try { sessionStorage.setItem(key, '1'); }
    catch { /* Dismiss for this page when storage is unavailable. */ }
    document.querySelector('.mast .logo').focus({ preventScroll: true });
  });
  document.querySelector('.mast').before(banner);
  // A page restored from the back/forward cache may predate dismissal.
  window.addEventListener('pageshow', event => {
    if (event.persisted && dismissed()) banner.remove();
  });
})();
