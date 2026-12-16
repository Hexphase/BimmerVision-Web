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
  const label = document.createElement('span');
  label.className = 'reading-now';
  menu.querySelector('summary').append(label);
  let current;
  function highlight() {
    let selected;
    for (const entry of entries) {
      if (entry.target.getBoundingClientRect().top <= 100) selected = entry.link;
    }
    if (selected === current) return;
    current?.removeAttribute('aria-current');
    selected?.setAttribute('aria-current', 'location');
    label.textContent = selected?.textContent || '';
    current = selected;
  }
  addEventListener('scroll', highlight, {passive: true});
  addEventListener('resize', highlight);
  highlight();
}

const finder = document.querySelector('#guide-find');
if (finder) {
  const field = finder.querySelector('input');
  const count = document.querySelector('#count');
  const results = document.querySelector('#results');
  const topics = [];
  for (const section of document.querySelectorAll('.articles section[id]')) {
    let topic;
    for (const item of section.querySelectorAll('h2,h3,dt,p,li,dd,figcaption')) {
      if (item.matches('h2,h3,dt')) {
        topic = {title:item.textContent.trim(), id:item.id || section.id, text:''};
        topics.push(topic);
      }
      if (topic) topic.text += ' ' + item.textContent.toLowerCase();
    }
  }
  finder.hidden = false;
  field.oninput = () => {
    results.replaceChildren();
    count.textContent = '';
    const query = field.value.trim().toLowerCase();
    if (!query) return;
    const matches = topics.filter(topic => query.split(/\s+/).every(word => topic.text.includes(word)))
      .sort((a,b) => Number(b.title.toLowerCase().includes(query))-Number(a.title.toLowerCase().includes(query)));
    count.textContent = matches.length ? matches.length + (matches.length === 1 ? ' topic' : ' topics') : 'No topics found. Try a shorter search.';
    for (const {title,id} of matches) {
      const link = document.createElement('a');
      link.textContent = title;
      link.href = '#' + id;
      results.append(link);
    }
  };
  field.onkeydown = event => {
    if (event.key === 'Enter') results.firstElementChild?.click();
  };
}
