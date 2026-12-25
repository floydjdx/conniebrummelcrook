/* Client-side site search: header suggestions + full /search/ page. No dependencies. */
(() => {
  const INDEX_URL = '/search-index.json';
  const MIN_QUERY = 2;
  const SUGGESTION_LIMIT = 5;
  const RESULT_LIMIT = 60;
  const POPULAR_SEARCHES = ['Meyers', 'Laura Secord', 'Nellie McClung', 'Study Guides', 'Ordering Info'];
  const TYPE_WEIGHT = { book: 8, biography: 6, guide: 5, series: 4, news: 2, page: 1 };
  const FILTER_ORDER = ['book', 'series', 'biography', 'guide', 'news', 'page'];

  let indexPromise = null;

  // -------------------------------------------------------------------------
  // Text helpers
  // -------------------------------------------------------------------------
  const escapeHtml = (value = '') =>
    String(value)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');

  const escapeRegExp = (value = '') => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function normalize(value = '') {
    return String(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-');
  }

  /** Normalize while remembering where each normalized character came from in the original string. */
  function normalizeWithMap(input = '') {
    let out = '';
    const map = [];
    for (let i = 0; i < input.length; i += 1) {
      const piece = input[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      for (let j = 0; j < piece.length; j += 1) {
        out += piece[j];
        map.push(i);
      }
    }
    return { out, map };
  }

  function tokenize(value = '') {
    return normalize(value).match(/[a-z0-9]+/g) || [];
  }

  function queryTokens(query = '') {
    let tokens = [...new Set(tokenize(query))];
    if (tokens.length > 1) {
      const longer = tokens.filter((t) => t.length > 1);
      if (longer.length) tokens = longer;
    }
    return tokens;
  }

  function highlight(text, tokens) {
    const raw = String(text ?? '');
    const usable = [...new Set(tokens.filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!usable.length) return escapeHtml(raw);
    const regex = new RegExp(`(${usable.map(escapeRegExp).join('|')})`, 'gi');
    return raw
      .split(regex)
      .map((part, i) => (i % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
      .join('');
  }

  // -------------------------------------------------------------------------
  // Index + ranking
  // -------------------------------------------------------------------------
  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(INDEX_URL, { headers: { Accept: 'application/json' } })
        .then((res) => {
          if (!res.ok) throw new Error(`Search index request failed (${res.status})`);
          return res.json();
        })
        .then((docs) =>
          docs.map((doc) => {
            const titleN = normalize(doc.title);
            const sectionN = normalize(doc.section || '');
            const summaryN = normalize(doc.summary || '');
            const corpus = `${doc.title} ${doc.section || ''} ${doc.summary || ''} ${doc.text || ''}`;
            const corpusN = normalize(corpus);
            return {
              ...doc,
              titleN,
              sectionN,
              summaryN,
              corpusN,
              titleWords: tokenize(doc.title),
              sectionWords: tokenize(doc.section || ''),
              summaryWords: tokenize(doc.summary || ''),
              corpusWords: tokenize(corpus),
            };
          })
        )
        .catch((error) => {
          indexPromise = null;
          throw error;
        });
    }
    return indexPromise;
  }

  function fieldScore(normalized, words, token, weights) {
    const [exact, prefix, substring] = weights;
    if (words.includes(token)) return exact;
    if (words.some((word) => word.startsWith(token))) return prefix;
    if (normalized.includes(token)) return substring;
    return 0;
  }

  function snippetFor(doc, tokens, normalizedQuery) {
    const summaryMatches = tokens.some((token) => doc.summaryN.includes(token));
    if (doc.summary && summaryMatches) return doc.summary;

    const source = doc.text || doc.summary || '';
    const { out, map } = normalizeWithMap(source);
    let first = -1;
    const ordered = [...tokens].sort((a, b) => b.length - a.length);
    for (const token of ordered) {
      const idx = out.indexOf(token);
      if (idx !== -1 && (first === -1 || idx < first)) first = idx;
    }
    if (first === -1) {
      if (normalizedQuery && normalize(doc.summary || '').includes(normalizedQuery)) return doc.summary;
      return source.slice(0, 190);
    }
    const startNorm = Math.max(0, first - 70);
    const endNorm = Math.min(out.length, first + 150);
    let start = map[startNorm] ?? 0;
    let end = (map[endNorm - 1] ?? source.length - 1) + 1;
    if (start > 0) {
      const nextSpace = source.indexOf(' ', start);
      if (nextSpace !== -1 && nextSpace <= first && nextSpace - start < 24) start = nextSpace + 1;
    }
    if (end < source.length) {
      const prevSpace = source.lastIndexOf(' ', end);
      if (prevSpace > end - 26) end = prevSpace;
    }
    let snippet = source.slice(start, end).trim();
    if (start > 0) snippet = `… ${snippet}`;
    if (end < source.length) snippet = `${snippet} …`;
    return snippet;
  }

  function searchDocs(docs, query) {
    const tokens = queryTokens(query);
    if (!tokens.length) return { tokens: [], results: [] };
    const normalizedQuery = tokens.join(' ');
    const evaluated = [];

    for (const doc of docs) {
      let matched = 0;
      let total = 0;
      for (const token of tokens) {
        const score = Math.max(
          fieldScore(doc.titleN, doc.titleWords, token, [112, 82, 48]),
          fieldScore(doc.summaryN, doc.summaryWords, token, [60, 40, 22]),
          fieldScore(doc.sectionN, doc.sectionWords, token, [46, 32, 16]),
          fieldScore(doc.corpusN, doc.corpusWords, token, [25, 17, 8])
        );
        if (score > 0) {
          matched += 1;
          total += score;
        }
      }
      if (!matched) continue;
      if (matched === tokens.length && normalizedQuery) {
        if (doc.titleN.includes(normalizedQuery)) total += 95;
        if (doc.summaryN.includes(normalizedQuery)) total += 42;
        if (doc.corpusN.includes(normalizedQuery)) total += 24;
      }
      total += TYPE_WEIGHT[doc.type] || 0;
      evaluated.push({ doc, matched, total, strict: matched === tokens.length });
    }

    const strict = evaluated.filter((e) => e.strict);
    const pool = strict.length ? strict : evaluated;
    pool.sort((a, b) => b.matched - a.matched || b.total - a.total || a.doc.title.localeCompare(b.doc.title));

    return {
      tokens,
      results: pool.map(({ doc, total, strict }) => ({
        ...doc,
        score: total,
        strict,
        snippet: snippetFor(doc, tokens, normalizedQuery),
      })),
    };
  }

  function refreshSearchUrl(query) {
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }

  // -------------------------------------------------------------------------
  // Header search + instant suggestions
  // -------------------------------------------------------------------------
  function initHeaderSearch() {
    const form = document.querySelector('[data-header-search]');
    if (!form) return;
    const input = form.querySelector('input[name="q"]');
    const panel = form.querySelector('.search-suggestions');
    if (!input || !panel) return;

    const state = { results: [], activeIndex: -1, open: false, ticket: 0 };

    const close = () => {
      state.open = false;
      state.activeIndex = -1;
      panel.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      form.classList.remove('is-open');
    };

    const setActive = (index) => {
      const links = [...panel.querySelectorAll('.search-suggestion')];
      if (!links.length) return;
      state.activeIndex = (index + links.length) % links.length;
      links.forEach((link, i) => {
        const active = i === state.activeIndex;
        link.classList.toggle('is-active', active);
        link.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) input.setAttribute('aria-activedescendant', link.id);
      });
      links[state.activeIndex]?.scrollIntoView({ block: 'nearest' });
    };

    const render = () => {
      const query = input.value.trim();
      const allUrl = `/search/?q=${encodeURIComponent(query)}`;
      if (!state.results.length) {
        panel.innerHTML = `<div class="search-suggestions__empty">No matches for “${escapeHtml(query)}”. Try a different word or <a href="${allUrl}">search all pages</a>.</div>
          <a class="search-suggestions__all" href="${allUrl}"><span>Search all pages for “${escapeHtml(query)}”</span><span aria-hidden="true">→</span></a>`;
      } else {
        panel.innerHTML =
          state.results
            .slice(0, SUGGESTION_LIMIT)
            .map(
              (r, i) => `<a class="search-suggestion" id="header-suggestion-${i}" role="option" aria-selected="false" href="${escapeHtml(r.url)}">
                <span class="search-suggestion__top"><span class="search-suggestion__badge">${escapeHtml(r.typeLabel)}</span><span class="search-suggestion__title">${highlight(r.title, state.tokens)}</span></span>
                <span class="search-suggestion__snippet">${highlight(r.snippet, state.tokens)}</span>
              </a>`
            )
            .join('') +
          `<a class="search-suggestions__all" href="${allUrl}"><span>See all results for “${escapeHtml(query)}”</span><span aria-hidden="true">→</span></a>`;
      }
      panel.querySelectorAll('.search-suggestion').forEach((link, i) => {
        link.addEventListener('mouseenter', () => setActive(i));
      });
      panel.hidden = false;
      state.open = true;
      input.setAttribute('aria-expanded', 'true');
      form.classList.add('is-open');
      state.activeIndex = -1;
      input.removeAttribute('aria-activedescendant');
    };

    const update = async () => {
      const query = input.value.trim();
      form.classList.toggle('has-value', Boolean(input.value));
      if (query.length < MIN_QUERY) {
        close();
        return;
      }
      const ticket = ++state.ticket;
      try {
        const docs = await loadIndex();
        if (ticket !== state.ticket || input.value.trim() !== query) return;
        const { results, tokens } = searchDocs(docs, query);
        state.results = results;
        state.tokens = tokens;
        render();
      } catch (error) {
        if (ticket !== state.ticket) return;
        state.results = [];
        panel.innerHTML = '<div class="search-suggestions__empty">Search is temporarily unavailable. Please try again.</div>';
        panel.hidden = false;
        state.open = true;
        input.setAttribute('aria-expanded', 'true');
      }
    };

    let debounceTimer = null;
    input.addEventListener('input', () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(update, 110);
    });

    input.addEventListener('focus', () => {
      form.classList.toggle('has-value', Boolean(input.value));
      if (input.value.trim().length >= MIN_QUERY && !state.open) update();
      else if (input.value.trim().length >= MIN_QUERY && state.results.length) render();
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        if (!state.open && input.value.trim().length >= MIN_QUERY) {
          event.preventDefault();
          update();
          return;
        }
        if (state.open) {
          event.preventDefault();
          setActive(state.activeIndex + 1);
        }
      } else if (event.key === 'ArrowUp') {
        if (state.open) {
          event.preventDefault();
          setActive(state.activeIndex - 1 < 0 ? panel.querySelectorAll('.search-suggestion').length - 1 : state.activeIndex - 1);
        }
      } else if (event.key === 'Escape') {
        if (state.open) {
          event.preventDefault();
          close();
        }
      } else if (event.key === 'Enter') {
        if (state.open && state.activeIndex >= 0) {
          const active = panel.querySelectorAll('.search-suggestion')[state.activeIndex];
          if (active) {
            event.preventDefault();
            window.location.href = active.href;
          }
        }
      }
    });

    form.addEventListener('submit', (event) => {
      const query = input.value.trim();
      if (!query) {
        event.preventDefault();
        input.focus();
        return;
      }
      if (state.open && state.activeIndex >= 0) {
        const active = panel.querySelectorAll('.search-suggestion')[state.activeIndex];
        if (active) {
          event.preventDefault();
          window.location.href = active.href;
        }
      }
    });

    document.addEventListener('click', (event) => {
      if (!form.contains(event.target)) close();
    });
  }

  // -------------------------------------------------------------------------
  // Full search page
  // -------------------------------------------------------------------------
  function initSearchPage() {
    const root = document.querySelector('[data-search-page]');
    if (!root) return;
    const form = root.querySelector('[data-search-form]');
    const input = root.querySelector('#search-page-input');
    const status = root.querySelector('[data-search-status]');
    const filtersEl = root.querySelector('[data-search-filters]');
    const resultsEl = root.querySelector('[data-search-results]');
    const emptyEl = root.querySelector('[data-search-empty]');
    if (!form || !input || !status || !filtersEl || !resultsEl || !emptyEl) return;

    const state = { query: '', allResults: [], tokens: [], filter: 'all', loaded: false, ticket: 0 };
    const arrowSvg = '<svg class="icon search-result__arrow" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';

    const promptHtml = (title, text, chips = POPULAR_SEARCHES) => `
      <div class="search-empty__icon" aria-hidden="true"><svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg></div>
      <h2 class="search-empty__title">${escapeHtml(title)}</h2>
      <p class="search-empty__text">${escapeHtml(text)}</p>
      <div class="search-empty__chips">${chips.map((s) => `<button class="chip chip--button" type="button" data-search-suggestion="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}</div>`;

    const showEmpty = (title, text, chips) => {
      emptyEl.innerHTML = promptHtml(title, text, chips);
      emptyEl.hidden = false;
    };

    const hideEmpty = () => {
      emptyEl.hidden = true;
    };

    const bindSuggestions = () => {
      emptyEl.querySelectorAll('[data-search-suggestion]').forEach((button) => {
        button.addEventListener('click', () => {
          input.value = button.dataset.searchSuggestion || '';
          runSearch(input.value, { updateUrl: true, focus: true });
        });
      });
    };

    const visibleResults = () => (state.filter === 'all' ? state.allResults : state.allResults.filter((r) => r.type === state.filter));

    const renderFilters = () => {
      if (!state.allResults.length) {
        filtersEl.hidden = true;
        filtersEl.innerHTML = '';
        return;
      }
      const counts = {};
      state.allResults.forEach((r) => {
        counts[r.type] = (counts[r.type] || 0) + 1;
      });
      // The home page document is a page for filtering purposes.
      const chips = [{ type: 'all', label: 'All', count: state.allResults.length }];
      FILTER_ORDER.forEach((type) => {
        if (!counts[type]) return;
        const label = type === 'page' ? 'Pages' : state.allResults.find((r) => r.type === type)?.typeLabel || type;
        chips.push({ type, label, count: counts[type] });
      });
      filtersEl.innerHTML = chips
        .map(
          (chip) =>
            `<button class="filter-chip${state.filter === chip.type ? ' is-active' : ''}" type="button" data-filter="${chip.type}" aria-pressed="${state.filter === chip.type ? 'true' : 'false'}">${escapeHtml(chip.label)} <span class="filter-chip__count">${chip.count}</span></button>`
        )
        .join('');
      filtersEl.hidden = false;
      filtersEl.querySelectorAll('[data-filter]').forEach((button) => {
        button.addEventListener('click', () => {
          state.filter = button.dataset.filter || 'all';
          renderFilters();
          renderResults();
        });
      });
    };

    const renderResults = () => {
      const results = visibleResults();
      if (!results.length) {
        resultsEl.innerHTML = '';
        return;
      }
      resultsEl.innerHTML = results
        .slice(0, RESULT_LIMIT)
        .map(
          (r) => `<a class="search-result" href="${escapeHtml(r.url)}">
            <div class="search-result__meta">
              <span class="search-result__badge">${escapeHtml(r.typeLabel)}</span>
              <span class="search-result__section">${escapeHtml(r.section)}</span>
            </div>
            <h2 class="search-result__title">${highlight(r.title, state.tokens)}</h2>
            <p class="search-result__snippet">${highlight(r.snippet, state.tokens)}</p>
            ${arrowSvg}
          </a>`
        )
        .join('');
    };

    const render = () => {
      const query = state.query;
      if (query.length < MIN_QUERY) {
        state.allResults = [];
        state.filter = 'all';
        resultsEl.innerHTML = '';
        filtersEl.hidden = true;
        if (!query) {
          status.textContent = '';
          showEmpty('Search the site', 'Search across books, biography, study guides, news, and more. Try one of these popular searches:');
        } else {
          status.textContent = 'Keep typing to search…';
          hideEmpty();
        }
        bindSuggestions();
        return;
      }

      const usable = state.allResults.length > 0;
      if (!usable) {
        // A strict-but-empty search or a partial search can both land here.
        state.filter = 'all';
        status.textContent = `No results for “${query}”`;
        filtersEl.hidden = true;
        filtersEl.innerHTML = '';
        resultsEl.innerHTML = '';
        showEmpty('No results found', `We couldn’t find anything matching “${query}”. Check the spelling or try one of these searches:`);
        bindSuggestions();
        return;
      }

      const validFilters = new Set(['all', ...state.allResults.map((r) => r.type)]);
      if (!validFilters.has(state.filter)) state.filter = 'all';
      const partial = state.allResults.every((r) => !r.strict);
      const shown = visibleResults().length;
      const total = state.allResults.length;
      const base = `${total} ${total === 1 ? 'result' : 'results'} for “${query}”`;
      status.textContent = state.filter === 'all' ? `${base}${partial ? ' — showing closest matches' : ''}` : `${shown} of ${base}`;
      hideEmpty();
      renderFilters();
      renderResults();
    };

    const runSearch = async (rawQuery, { updateUrl = false, focus = false } = {}) => {
      const query = rawQuery.trim();
      state.query = query;
      const ticket = ++state.ticket;
      if (updateUrl) refreshSearchUrl(query);
      if (focus) input.focus();

      if (query.length < MIN_QUERY) {
        render();
        return;
      }

      status.textContent = 'Searching…';
      filtersEl.hidden = true;
      resultsEl.innerHTML = '';
      hideEmpty();

      try {
        const docs = await loadIndex();
        if (ticket !== state.ticket) return;
        const { results, tokens } = searchDocs(docs, query);
        state.allResults = results;
        state.tokens = tokens;
        render();
      } catch (error) {
        if (ticket !== state.ticket) return;
        state.allResults = [];
        state.tokens = [];
        status.textContent = '';
        resultsEl.innerHTML = '';
        filtersEl.hidden = true;
        showEmpty('Search is temporarily unavailable', 'Please check your connection and try again in a moment.', []);
        bindSuggestions();
      }
    };

    let debounceTimer = null;
    input.addEventListener('input', () => {
      window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => runSearch(input.value, { updateUrl: true }), 120);
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      window.clearTimeout(debounceTimer);
      runSearch(input.value, { updateUrl: true });
    });

    const initialQuery = new URLSearchParams(window.location.search).get('q') || '';
    input.value = initialQuery;
    runSearch(initialQuery);
    bindSuggestions();
  }

  // -------------------------------------------------------------------------
  // Keyboard shortcuts ("/" and Cmd/Ctrl+K)
  // -------------------------------------------------------------------------
  function initShortcuts() {
    const isTypingTarget = (el) =>
      el &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

    const pickSearchInput = () => {
      const pageInput = document.getElementById('search-page-input');
      const headerInput = document.getElementById('header-search-input');
      if (pageInput && pageInput.offsetParent !== null) return pageInput;
      if (headerInput && headerInput.closest('.header-search')?.offsetParent !== null) return headerInput;
      return null;
    };

    document.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      const isSlash = event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey;
      const isK = (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k';
      if (!isSlash && !isK) return;
      const target = pickSearchInput();
      if (target) {
        event.preventDefault();
        target.focus();
        target.select();
      } else if (isSlash && !document.querySelector('[data-search-page]')) {
        event.preventDefault();
        window.location.href = '/search/';
      }
    });
  }

  initHeaderSearch();
  initSearchPage();
  initShortcuts();
})();
