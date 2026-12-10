// Existing car, backup, and setup links still open the player on the same origin.
(() => {
  const routes = new Set([
    '#home', '#recordings', '#carConnection', '#googleDriveConnection', '#googleAccount',
    '#backup', '#settings', '#connection', '#about'
  ]);
  function openLegacyRoute() {
    const query = new URLSearchParams(location.search);
    const handoff = new URLSearchParams(location.hash.slice(1));
    if (routes.has(location.hash) ||
        ['car', 'address', 'playback'].some(key => query.has(key)) ||
        ['car', 'code', 'backup'].some(key => handoff.has(key))) {
      location.replace('player.html' + location.search + location.hash);
    }
  }
  openLegacyRoute();
  addEventListener('hashchange', openLegacyRoute);
})();
