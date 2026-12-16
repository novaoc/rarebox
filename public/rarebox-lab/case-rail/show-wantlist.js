(() => {
  'use strict';

  const KEY = 'rarebox_case_rail_show_wants_v1';
  const SAMPLE = 'rarebox-demo:park-table';
  const $ = (id) => document.getElementById(id);
  const catalog = new Map((window.RAREBOX_PUBLIC_CATALOG || []).map(card => [card.id, card]));
  const identity = (card, finish = card.print) => [card.set, card.num, finish, card.lang].join(' · ');
  const seed = ['eevee-first-en', 'ahri-sig-en'].filter(id => catalog.has(id));
  const sample = [
    { id: 'eevee-first-en', ask: 1200 },
    { id: 'eevee-mirror-en', ask: 1050 },
    { id: 'ahri-sig-en', ask: 2700 },
    { id: 'luffy-std-en', ask: 500 },
    { id: 'eevee-first-en', ask: 1100, unknownFinish: true }
  ].filter(row => catalog.has(row.id));
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const list = $('wantlist-cards');
  const choice = $('wantlist-choice');
  const add = $('wantlist-add');
  const sampleInput = $('qr-input');
  let unsaved = false;

  function decode(raw) {
    try {
      const ids = JSON.parse(raw);
      return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && catalog.has(id)) : seed);
    } catch {
      return new Set(seed);
    }
  }

  let wants = new Set(seed);
  function readSaved() {
    if (!unsaved) {
      try { wants = decode(localStorage.getItem(KEY)); } catch { /* keep in-page state */ }
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify([...wants]));
      unsaved = false;
    } catch {
      unsaved = true;
    }
    return unsaved ? ' Changes are only kept in this tab until reload.' : '';
  }

  function node(tag, content, className) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (content) element.textContent = content;
    return element;
  }

  function updatePicker() {
    for (const option of choice.options) {
      option.disabled = option.value === '' || wants.has(option.value);
    }
    if (!catalog.has(choice.value) || wants.has(choice.value)) choice.value = '';
    add.disabled = !choice.value;
  }

  function renderWants() {
    list.replaceChildren(...[...wants].map(id => {
      const card = catalog.get(id);
      const row = node('li', '', 'wantlist-row');
      const text = node('div', '', 'wantlist-identity');
      text.append(node('strong', card.name), node('small', identity(card)));
      const remove = node('button', 'Remove', 'btn');
      remove.type = 'button';
      remove.dataset.wantRemove = id;
      remove.setAttribute('aria-label', 'Remove ' + card.name + ' · ' + identity(card) + ' from demo wantlist');
      row.append(text, remove);
      return row;
    }));
    $('wantlist-empty').hidden = wants.size !== 0;
    updatePicker();
  }

  function kindFor(row) {
    if (!row.unknownFinish) return wants.has(row.id) ? 'exact' : '';
    // An unspecified finish must never match an exact printing. Same
    // set, number and language is enough to flag it for manual checking.
    const offered = catalog.get(row.id);
    return [...wants].some(id => {
      const wanted = catalog.get(id);
      return wanted.game === offered.game && wanted.set === offered.set &&
        wanted.num === offered.num && wanted.lang === offered.lang;
    }) ? 'possible' : '';
  }

  function renderMatches() {
    if ($('match-results').hidden) return;
    const exactOnly = $('matches-only').checked;
    const rated = sample.map(row => ({ row, kind: kindFor(row) }));
    const exact = rated.filter(({ kind }) => kind === 'exact');
    const possibleCount = rated.filter(({ kind }) => kind === 'possible').length;
    $('match-heading').textContent = exact.length + (exact.length === 1 ? ' exact match' : ' exact matches');
    const note = $('possible-note');
    note.hidden = !possibleCount || !exactOnly;
    note.textContent = possibleCount === 1
      ? 'One possible match has an unknown finish. Show all listings to check it.'
      : possibleCount + ' possible matches have an unknown finish. Show all listings to check them.';
    const results = exactOnly ? exact : rated;
    const rows = results.map(({ row, kind }) => {
      const card = catalog.get(row.id);
      const item = node('div', '', 'match-row');
      // Do not read, preload or request card art on this view. Requests
      // that change with a private wantlist would reveal match choices.
      const slot = node('span', '', 'art card-art');
      slot.setAttribute('aria-hidden', 'true');
      const placeholder = node('span', '', 'art-placeholder');
      placeholder.append(node('b', 'RB'), node('small', card.game));
      slot.append(placeholder);
      const text = node('div', '', 'match-identity');
      text.append(node('h3', card.name), node('small', identity(card, row.unknownFinish ? 'Finish unspecified' : card.print)));
      const label = kind === 'exact' ? 'On your list' : kind === 'possible'
        ? 'Possible · check finish' : row.unknownFinish ? 'Finish not verified' : '';
      if (label) {
        const tag = node('div');
        tag.append(node('span', label, 'tag'));
        text.append(tag);
      }
      const ask = node('b', usd.format(row.ask / 100));
      ask.append(node('small', 'Demo ask', 'demo-ask'));
      item.append(slot, text, ask);
      return item;
    });
    $('match-list').replaceChildren(...(rows.length ? rows : [
      node('p', 'No exact matches at this sample table. Edit your demo wantlist or show all listings.', 'empty')
    ]));
  }

  function update(message) {
    const warning = save();
    renderWants();
    renderMatches();
    $('wantlist-status').textContent = message + warning;
  }

  for (const card of catalog.values()) {
    const option = node('option', card.name + ' · ' + identity(card));
    option.value = card.id;
    choice.append(option);
  }
  choice.addEventListener('change', updatePicker);
  $('wantlist-form').addEventListener('submit', event => {
    event.preventDefault();
    const card = catalog.get(choice.value);
    readSaved();
    if (!card || wants.has(card.id)) { renderWants(); return; }
    wants.add(card.id);
    update(card.name + ' · ' + card.print + ' added.');
    choice.focus();
  });
  list.addEventListener('click', event => {
    const button = event.target.closest('[data-want-remove]');
    if (!button) return;
    const id = button.dataset.wantRemove;
    const position = [...list.children].indexOf(button.closest('li'));
    readSaved();
    if (!wants.delete(id)) { renderWants(); return; }
    const card = catalog.get(id);
    update(card.name + ' · ' + card.print + ' removed.');
    const buttons = list.querySelectorAll('[data-want-remove]');
    (buttons[Math.min(position, buttons.length - 1)] || choice).focus();
  });
  function syncSaved() {
    readSaved();
    renderWants();
    renderMatches();
  }
  window.addEventListener('storage', event => {
    if (event.storageArea === localStorage && (event.key === KEY || event.key === null) && !unsaved) syncSaved();
  });
  window.addEventListener('pageshow', syncSaved);

  $('sample-qr').addEventListener('click', () => {
    sampleInput.value = SAMPLE;
    $('qr-form').requestSubmit();
  });
  $('qr-form').addEventListener('submit', event => {
    event.preventDefault();
    const valid = sampleInput.value.trim() === SAMPLE;
    sampleInput.value = '';
    $('match-results').hidden = !valid;
    if (!valid) {
      $('match-list').replaceChildren();
      $('show-status').textContent = 'This prototype accepts only the sample table. Try “Use sample table.”';
      return;
    }
    renderMatches();
    $('show-status').textContent = 'Sample table checked against your demo wantlist.';
  });
  $('matches-only').addEventListener('change', renderMatches);
  syncSaved();
})();
