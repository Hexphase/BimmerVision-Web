// The articles and contact links also work as plain HTML. Search stays on the device.
(() => {
  const ignored = new Set('i my me a an it the you after when can how do to in is if says shows that for on at get have with off while of being does and what why there are this not was'.split(' '));
  function normalize(value) {
    return value.toLowerCase().replace(/['’]/g, '').replace(/head[ -]?unit/g, 'headunit')
      .replace(/wi[ -]?fi/g, 'wifi').replace(/shut(?:s|ting)? down/g, 'shutdown')
      .replace(/reboots?|restarts?|booting|boots?/g, 'boot')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }

  // Rank symptoms above mentions in an answer. Allow a few unrelated words in full questions.
  function find(items, query) {
    const words = [...new Set(query.split(' ').filter(word => !ignored.has(word)))];
    if (!words.length) return [];
    return items.map(item => {
      let hits = 0, score = 0;
      for (const word of words) {
        const match = text => word.length > 2 ? text.includes(word) : (' ' + text + ' ').includes(' ' + word + ' ');
        const points = match(item.heading) ? 8 : match(item.terms) ? 6 : match(item.body) ? 1 : 0;
        if (points) hits++;
        score += points;
      }
      return {item, hits, score};
    }).filter(result => result.hits >= Math.ceil(words.length * 0.6))
      .sort((a, b) => b.score - a.score || b.hits - a.hits)
      .map(result => result.item);
  }

  function speedAdvice(rate, flush, stalls) {
    const findings = [];
    if (rate < 3) findings.push('Below the recorder’s estimated 3 MB/s workload. Video can arrive faster than this drive can save it.');
    else if (rate < 10) findings.push('Below the 10 MB/s target. There is less room to catch up after a pause.');
    if (flush >= 2000) findings.push('The longest flush reached two seconds or more. A pause this long can cause a backlog even at high write speeds.');
    else if (stalls) findings.push('The test reported a stall or unfinished catch-up. Check the maximum write time as well as the flush.');
    return findings.length
      ? findings.join(' ') + ' Compare another drive in the same port, then test a different data port.'
      : 'Both readings meet the targets. Check a longer recording. If the warning returns, compare CPU and USB queue readings in Recording Health.';
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {normalize, find, speedAdvice};
    return;
  }

  const root = document.querySelector('#troubleshooter');
  const answers = root.querySelector('#answers');
  const topics = root.querySelector('#topics');
  const buttons = [...topics.querySelectorAll('[data-topic]')];
  const search = document.querySelector('#symptom');
  const clear = document.querySelector('#clear-query');
  const empty = root.querySelector('#no-answers');
  const title = root.querySelector('#topic-title');
  const count = root.querySelector('#answer-count');
  const picker = document.createElement('select');
  picker.setAttribute('aria-label', 'Browse by topic');
  for (const button of buttons) {
    picker.add(new Option(button.textContent, button.dataset.topic));
  }
  topics.append(picker);

  const items = [...answers.querySelectorAll('details')].map(el => ({
    el, heading: normalize(el.querySelector('summary').textContent),
    terms: normalize(el.dataset.terms), body: normalize(el.querySelector('.answer').textContent)
  }));
  const index = new Map(items.map(item => [item.el.id, item.el]));

  let category = 'common';
  function show() {
    const query = normalize(search.value);
    let matches = items;
    if (query) matches = find(items, query);
    else if (category === 'common') {
      matches = items.filter(item => item.el.dataset.rank)
        .sort((a, b) => Number(a.el.dataset.rank) - Number(b.el.dataset.rank));
    } else if (category !== 'all') matches = items.filter(item => item.el.dataset.topic === category);

    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(!query && category === button.dataset.topic));
    }
    picker.value = query ? '' : category;
    root.classList.toggle('searching', Boolean(query));
    title.textContent = query ? 'Search results' : picker.selectedOptions[0].textContent;
    count.textContent = matches.length + (matches.length === 1 ? ' question' : ' questions');
    empty.hidden = matches.length > 0;
    clear.hidden = !search.value;
    for (const {el} of items) {
      el.open = false;
      el.hidden = true;
    }
    for (const {el} of matches) {
      answers.append(el);
      el.hidden = false;
    }
  }

  function clearArticleHash() {
    if (index.has(location.hash.slice(1))) history.replaceState(null, '', location.href.split('#')[0]);
  }
  function filter(topic) {
    clearArticleHash();
    category = topic;
    search.value = '';
    show();
    if (root.getBoundingClientRect().top < 0) root.scrollIntoView();
  }
  topics.addEventListener('click', event => {
    const button = event.target.closest('button[data-topic]');
    if (button) filter(button.dataset.topic);
  });
  const searching = new Option('Search all topics', '');
  searching.disabled = true;
  picker.add(searching, 0);
  picker.addEventListener('change', () => filter(picker.value));
  empty.querySelector('button').addEventListener('click', () => {
    filter('all');
    answers.querySelector('details:not([hidden]) summary').focus();
  });
  search.addEventListener('input', () => {
    clearArticleHash();
    show();
  });
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    const first = answers.querySelector('details:not([hidden])');
    if (first && location.hash === '#' + first.id) navigate();
    else if (first) location.hash = first.id;
  });
  clear.addEventListener('click', () => {
    search.value = '';
    clearArticleHash();
    show();
    search.focus();
  });

  function navigate() {
    const target = index.get(location.hash.slice(1));
    if (!target) return;
    if (target.hidden) {
      search.value = '';
      category = target.dataset.topic;
      show();
    }
    target.open = true;
    target.querySelector('summary').focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
  window.addEventListener('hashchange', navigate);
  // Native fragment scrolling can reset focus after deferred scripts have run.
  window.addEventListener('pageshow', () => {
    const target = index.get(location.hash.slice(1));
    if (target?.open && document.activeElement === document.body) {
      target.querySelector('summary').focus({preventScroll:true});
    }
  });
  answers.addEventListener('click', event => {
    const summary = event.target.closest('summary');
    if (!summary) return;
    const article = summary.parentElement;
    if (!article.open) history.replaceState(null, '', '#' + article.id);
    else if (location.hash === '#' + article.id) clearArticleHash();
  });

  const form = document.querySelector('#speed-check');
  const output = form.querySelector('output');
  form.elements.unit.addEventListener('change', () => {
    form.elements.flush.placeholder = form.elements.unit.value === 's' ? '0.8' : '800';
  });
  form.addEventListener('input', () => { output.textContent = ''; });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const rate = form.elements.rate.valueAsNumber;
    const flush = form.elements.flush.valueAsNumber;
    const stalls = form.elements.stalls.checked;
    const milliseconds = form.elements.unit.value === 's' ? flush * 1000 : flush;
    output.textContent = speedAdvice(rate, milliseconds, stalls);
  });
  form.hidden = false;
  document.querySelector('.help-search').hidden = false;
  topics.hidden = false;
  root.querySelector('.answer-heading').hidden = false;
  root.classList.add('interactive');
  show();
  navigate();
})();
