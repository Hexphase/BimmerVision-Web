// The full guide and its index remain usable without scripting.
const menu = document.querySelector('aside details');
if (menu) {
  const compact = matchMedia('(max-width: 900px)');
  const adapt = () => { menu.open = !compact.matches; };
  adapt();
  compact.addEventListener('change', adapt);
  const entries = Array.from(menu.querySelectorAll('a[href^="#"]'), link => ({
    link, target: document.getElementById(link.hash.slice(1))
  })).filter(entry => entry.target);
  menu.addEventListener('click', event => {
    if (compact.matches && event.target.closest('a')) menu.open = false;
  });
  let current;
  function highlight() {
    let selected;
    for (const entry of entries) {
      if (entry.target.getBoundingClientRect().top <= 100) selected = entry.link;
    }
    if (selected === current) return;
    current?.removeAttribute('aria-current');
    selected?.setAttribute('aria-current', 'location');
    current = selected;
  }
  addEventListener('scroll', highlight, {passive: true});
  addEventListener('resize', highlight);
  highlight();
}
