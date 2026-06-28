(() => {
  'use strict';
  const library = window.TOPIC_LIBRARY;
  const topics = library.topics;
  const aliases = Object.fromEntries(Object.entries(library.aliases).map(([key, value]) => [normalize(key), normalize(value)]));
  const state = { category: '', grades: new Set(), mechanism: '', phenomenon: '', query: '' };
  const el = Object.fromEntries(['category-nav','grade-filter','mechanism-filter','phenomenon-filter','search-input','reset-button','result-count','active-hint','topic-list','empty-state','footer-count'].map(id => [id, document.getElementById(id)]));

  function normalize(value) { return String(value || '').normalize('NFKC').toLocaleLowerCase('zh-CN').trim(); }
  function queryTokens() { return normalize(state.query).split(/\s+/).filter(Boolean).map(token => aliases[token] || token); }
  function create(tag, className, text) { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; }
  function appendHighlighted(parent, text, tokens) {
    if (!tokens.length) { parent.textContent = text; return; }
    const normalized = normalize(text);
    const ranges = [];
    for (const token of tokens) {
      let start = 0;
      while (token && (start = normalized.indexOf(token, start)) >= 0) { ranges.push([start, start + token.length]); start += token.length; }
    }
    ranges.sort((a,b) => a[0]-b[0] || b[1]-a[1]);
    const merged = [];
    for (const range of ranges) {
      const last = merged.at(-1);
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]); else merged.push([...range]);
    }
    let cursor = 0;
    for (const [start, end] of merged) {
      if (start > cursor) parent.append(text.slice(cursor, start));
      const mark = create('mark', '', text.slice(start, end)); parent.append(mark); cursor = end;
    }
    if (cursor < text.length) parent.append(text.slice(cursor));
  }

  function buildControls() {
    const categoryCounts = Object.fromEntries(library.categories.map(category => [category, topics.filter(topic => topic.category === category).length]));
    [['', '全部', topics.length], ...library.categories.map(category => [category, category, categoryCounts[category]])].forEach(([value, label, count]) => {
      const button = create('button', 'category-button'); button.type = 'button'; button.dataset.value = value; button.setAttribute('aria-pressed', String(value === state.category));
      button.append(label, create('span', 'count-badge', count)); button.addEventListener('click', () => { state.category = value; render(); }); el['category-nav'].append(button);
    });
    for (const grade of ['S','A','B','C']) {
      const button = create('button', 'grade-button', grade); button.type = 'button'; button.dataset.value = grade; button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => { state.grades.has(grade) ? state.grades.delete(grade) : state.grades.add(grade); render(); }); el['grade-filter'].append(button);
    }
    fillSelect(el['mechanism-filter'], library.taxonomy.mechanismTags);
    fillSelect(el['phenomenon-filter'], library.taxonomy.phenomenonTags);
    el['mechanism-filter'].addEventListener('change', event => { state.mechanism = event.target.value; render(); });
    el['phenomenon-filter'].addEventListener('change', event => { state.phenomenon = event.target.value; render(); });
    el['search-input'].addEventListener('input', event => { state.query = event.target.value; render(); });
    el['reset-button'].addEventListener('click', reset);
    document.addEventListener('keydown', event => { if (event.key === '/' && document.activeElement !== el['search-input']) { event.preventDefault(); el['search-input'].focus(); } });
    el['footer-count'].textContent = topics.length;
  }
  function fillSelect(select, values) { for (const value of values) { const option = create('option', '', value); option.value = value; select.append(option); } }

  function matches(topic, tokens) {
    if (state.category && topic.category !== state.category) return false;
    if (state.grades.size && !state.grades.has(topic.grade)) return false;
    if (state.mechanism && !topic.mechanismTags.includes(state.mechanism)) return false;
    if (state.phenomenon && !topic.phenomenonTags.includes(state.phenomenon)) return false;
    return tokens.every(token => topic.searchText.includes(token));
  }

  function topicCard(topic, tokens) {
    const article = create('article', 'topic-card'); article.id = topic.id;
    const trigger = create('button', 'topic-trigger'); trigger.type = 'button'; trigger.setAttribute('aria-expanded', 'false'); trigger.setAttribute('aria-controls', 'detail-' + topic.id);
    trigger.append(create('span', 'grade grade-' + topic.grade, topic.grade));
    const main = create('span', 'topic-main'); main.append(create('span', 'topic-id', topic.id));
    const title = create('span', 'topic-title'); appendHighlighted(title, topic.title, tokens); main.append(title);
    const tags = create('span', 'tags');
    topic.mechanismTags.forEach(tag => { const node = create('span', 'tag'); appendHighlighted(node, tag, tokens); tags.append(node); });
    topic.phenomenonTags.forEach(tag => { const node = create('span', 'tag tag-phenomenon'); appendHighlighted(node, tag, tokens); tags.append(node); });
    main.append(tags); trigger.append(main, create('span', 'chevron', '⌄'));
    const detail = create('div', 'topic-detail'); detail.id = 'detail-' + topic.id; detail.hidden = true;
    detail.append(detailBlock('现象', topic.phenomenon, tokens), detailBlock('核心原理', topic.principle, tokens));
    trigger.addEventListener('click', () => toggle(trigger, detail, article)); article.append(trigger, detail); return article;
  }
  function detailBlock(label, text, tokens) { const block = create('div', 'detail-block'); block.append(create('span', 'detail-label', label)); const p = create('p'); appendHighlighted(p, text, tokens); block.append(p); return block; }
  function toggle(trigger, detail, article, forceOpen = false) {
    const open = forceOpen || trigger.getAttribute('aria-expanded') !== 'true'; trigger.setAttribute('aria-expanded', String(open)); detail.hidden = !open;
    if (open && location.hash !== '#' + article.id) history.replaceState(null, '', '#' + article.id);
    if (!open && location.hash === '#' + article.id) history.replaceState(null, '', location.pathname + location.search);
  }

  function render() {
    const tokens = queryTokens();
    document.querySelectorAll('.category-button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === state.category)));
    document.querySelectorAll('.grade-button').forEach(button => button.setAttribute('aria-pressed', String(state.grades.has(button.dataset.value))));
    const results = topics.filter(topic => matches(topic, tokens)).sort((a,b) => b.score-a.score || a.id.localeCompare(b.id));
    el['topic-list'].replaceChildren(...results.map(topic => topicCard(topic, tokens)));
    el['result-count'].textContent = results.length; el['empty-state'].hidden = results.length !== 0;
    const hints = [state.category || '全部学科']; if (state.grades.size) hints.push([...state.grades].sort().join('/') + '级'); if (state.mechanism) hints.push(state.mechanism); if (state.phenomenon) hints.push(state.phenomenon); hints.push('按潜力排序'); el['active-hint'].textContent = hints.join(' · ');
    openHashTarget();
  }
  function openHashTarget() { const id = decodeURIComponent(location.hash.slice(1)); if (!id) return; const article = document.getElementById(id); if (!article) return; const trigger = article.querySelector('.topic-trigger'); const detail = article.querySelector('.topic-detail'); toggle(trigger, detail, article, true); requestAnimationFrame(() => article.scrollIntoView({ block: 'start' })); }
  function reset() { state.category = ''; state.grades.clear(); state.mechanism = ''; state.phenomenon = ''; state.query = ''; el['mechanism-filter'].value = ''; el['phenomenon-filter'].value = ''; el['search-input'].value = ''; history.replaceState(null, '', location.pathname + location.search); render(); }

  buildControls(); render(); window.addEventListener('hashchange', openHashTarget);
})();
