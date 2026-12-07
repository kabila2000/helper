import { el, mount } from './dom.js';
import {
  search,
  knowledge,
  DOMAIN_LABELS,
  LANG_LABELS,
  LANG_ORDER,
  HW_TOPIC_LABELS,
  HW_TOPIC_ORDER,
  groupByLang,
  groupByHardwareTopic,
  kindOf,
} from '../knowledge/index.js';

const DOMAIN_TONE = { everyday: 'badge-green', decision: 'badge-blue', coding: 'badge-amber' };

function countBy(pred) {
  return knowledge.filter(pred).length;
}

function badgeFor(entry) {
  if (entry.domain !== 'coding') {
    return el('span', { class: `badge ${DOMAIN_TONE[entry.domain] || 'badge-gray'}`, text: DOMAIN_LABELS[entry.domain] });
  }
  if (kindOf(entry) === 'hardware') {
    return el('span', { class: 'badge badge-purple', text: HW_TOPIC_LABELS[entry.topic || 'hardware-general'] });
  }
  return el('span', { class: 'badge badge-gray', text: LANG_LABELS[entry.lang || 'general'] });
}

function resultCard(entry) {
  const isCoding = entry.domain === 'coding';
  const isHardware = isCoding && kindOf(entry) === 'hardware';

  return el(
    'article',
    { class: `card knowledge-card${isHardware ? ' hw-card' : ''}` },
    el(
      'div',
      { class: 'session-card-head' },
      badgeFor(entry),
      el('span', { class: 'micro', text: isCoding ? (isHardware ? 'hardware' : 'error reference') : 'technique' })
    ),
    el('h3', { text: entry.title }),
    entry.symptom ? el('p', { class: 'code-quote', text: entry.symptom }) : null,
    el('p', { class: 'muted', text: entry.summary || entry.cause }),
    entry.fix
      ? el(
          'div',
          { class: 'fix-block' },
          el('span', { class: 'fix-label', text: isHardware ? 'How to fix / do it' : 'Fix' }),
          el('p', { text: entry.fix })
        )
      : null,
    entry.keywords?.length
      ? el('div', { class: 'chip-row' }, entry.keywords.slice(0, 6).map((k) => el('span', { class: 'chip static', text: k })))
      : null
  );
}

function groupSection(label, items, note) {
  return el(
    'section',
    { class: 'kb-group' },
    el(
      'div',
      { class: 'kb-group-head' },
      el('h2', { class: 'kb-group-title', text: label }),
      el('span', { class: 'micro', text: note || `${items.length} entr${items.length === 1 ? 'y' : 'ies'}` })
    ),
    el('div', { class: 'knowledge-grid' }, items.map(resultCard))
  );
}

export function renderKnowledge(app, ctx, params = {}) {
  let query = params.q || '';
  let domain = params.domain || 'all';
  let kind = params.kind || 'all'; // coding only: all | software | hardware
  let topic = params.topic || 'all'; // hardware only
  let lang = params.lang || 'all'; // software only

  const resultsNode = el('div', { class: 'knowledge-results' });

  const domainDefs = [
    { id: 'all', label: `All (${knowledge.length})` },
    { id: 'everyday', label: DOMAIN_LABELS.everyday },
    { id: 'decision', label: DOMAIN_LABELS.decision },
    { id: 'coding', label: `Coding (${countBy((e) => e.domain === 'coding')})` },
  ];

  const domainChips = domainDefs.map((d) =>
    el('button', {
      class: `chip${domain === d.id ? ' chip-active' : ''}`,
      type: 'button',
      text: d.label,
      onClick: () => {
        domain = d.id;
        if (domain !== 'coding') kind = topic = lang = 'all';
        syncChips();
        renderResults();
      },
    })
  );

  // --- kind row: Software vs Hardware (only under Coding) ------------------
  const kindDefs = [
    { id: 'all', label: `All coding (${countBy((e) => e.domain === 'coding')})` },
    { id: 'software', label: `💻 Software (${countBy((e) => e.domain === 'coding' && kindOf(e) === 'software')})` },
    { id: 'hardware', label: `🔧 Hardware (${countBy((e) => e.domain === 'coding' && kindOf(e) === 'hardware')})` },
  ];
  const kindRow = el('div', { class: 'toolbar sub-toolbar', role: 'group', 'aria-label': 'Software or hardware' });
  const kindChips = kindDefs.map((d) =>
    el('button', {
      class: `chip chip-kind${kind === d.id ? ' chip-active' : ''}`,
      type: 'button',
      text: d.label,
      onClick: () => {
        kind = d.id;
        topic = lang = 'all';
        syncChips();
        renderResults();
      },
    })
  );
  kindRow.append(...kindChips);

  // --- topic row: Raspberry Pi, Arduino, … (hardware only) -----------------
  const topicDefs = [
    { id: 'all', label: 'All hardware' },
    ...HW_TOPIC_ORDER.map((t) => ({
      id: t,
      label: `${HW_TOPIC_LABELS[t]} ${countBy((e) => e.domain === 'coding' && kindOf(e) === 'hardware' && e.topic === t)}`,
    })),
  ];
  const topicRow = el('div', { class: 'toolbar sub-toolbar', role: 'group', 'aria-label': 'Filter by hardware topic' });
  const topicChips = topicDefs.map((d) =>
    el('button', {
      class: `chip chip-lang${topic === d.id ? ' chip-active' : ''}`,
      type: 'button',
      text: d.label,
      onClick: () => {
        topic = d.id;
        syncChips();
        renderResults();
      },
    })
  );
  topicRow.append(...topicChips);

  // --- lang row: JavaScript, Python, … (software only) --------------------
  const langDefs = [
    { id: 'all', label: 'All languages' },
    ...LANG_ORDER.map((l) => ({
      id: l,
      label: `${LANG_LABELS[l]} ${countBy((e) => e.domain === 'coding' && kindOf(e) === 'software' && (e.lang || 'general') === l)}`,
    })),
  ];
  const langRow = el('div', { class: 'toolbar sub-toolbar', role: 'group', 'aria-label': 'Filter by language' });
  const langChips = langDefs.map((d) =>
    el('button', {
      class: `chip chip-lang${lang === d.id ? ' chip-active' : ''}`,
      type: 'button',
      text: d.label,
      onClick: () => {
        lang = d.id;
        syncChips();
        renderResults();
      },
    })
  );
  langRow.append(...langChips);

  function syncChips() {
    domainChips.forEach((c, i) => c.classList.toggle('chip-active', domain === domainDefs[i].id));
    kindChips.forEach((c, i) => c.classList.toggle('chip-active', kind === kindDefs[i].id));
    topicChips.forEach((c, i) => c.classList.toggle('chip-active', topic === topicDefs[i].id));
    langChips.forEach((c, i) => c.classList.toggle('chip-active', lang === langDefs[i].id));

    // Filter rows stay visible while searching so active filters remain changeable.
    const codingDomain = domain === 'coding';
    kindRow.hidden = !codingDomain;
    topicRow.hidden = !codingDomain || (kind !== 'all' && kind !== 'hardware');
    langRow.hidden = !codingDomain || (kind !== 'all' && kind !== 'software');
  }

  const searchInput = el('input', {
    class: 'input search-input',
    type: 'search',
    placeholder: 'Search techniques, errors and hardware — try “raspberry pi boot”, “keyerror” or “procrastinate”…',
    value: query,
    onInput: (e) => {
      query = e.target.value;
      syncChips();
      renderResults();
    },
  });

  function renderResults() {
    let results = search(query, {
      domain: domain === 'all' ? undefined : domain,
      lang: lang === 'all' ? undefined : lang,
      limit: 300,
    });

    // Kind/topic are view-level filters (search only knows domain + lang).
    if (kind === 'hardware') results = results.filter((e) => kindOf(e) === 'hardware');
    if (kind === 'software') results = results.filter((e) => kindOf(e) === 'software');
    if (topic !== 'all') results = results.filter((e) => (e.topic || 'hardware-general') === topic);

    const heading = query.trim()
      ? `${results.length} result${results.length === 1 ? '' : 's'} for “${query.trim()}”`
      : `${results.length} entr${results.length === 1 ? 'y' : 'ies'}`;

    if (query.trim()) {
      // Ranked search: order matters more than grouping.
      mount(
        resultsNode,
        el('p', { class: 'muted results-count', text: heading }),
        results.length
          ? el('div', { class: 'knowledge-grid' }, results.map(resultCard))
          : emptyState()
      );
      return;
    }

    const sections = [];
    const everyday = results.filter((e) => e.domain === 'everyday');
    const decision = results.filter((e) => e.domain === 'decision');
    let coding = results.filter((e) => e.domain === 'coding');

    if (everyday.length) sections.push(groupSection('Everyday techniques', everyday));
    if (decision.length) sections.push(groupSection('Decision techniques', decision));

    // Coding: split into hardware (topics) and software (languages).
    if (coding.length) {
      if (kind !== 'software') {
        let hw = coding.filter((e) => kindOf(e) === 'hardware');
        if (topic !== 'all') hw = hw.filter((e) => (e.topic || 'hardware-general') === topic);
        sections.push(...groupByHardwareTopic(hw).map((g) => groupSection(`🔧 ${g.label}`, g.entries)));
      }

      if (kind !== 'hardware') {
        let sw = coding.filter((e) => kindOf(e) === 'software');
        if (lang !== 'all') sw = sw.filter((e) => (e.lang || 'general') === lang);
        sections.push(...groupByLang(sw).map((g) => groupSection(g.label, g.entries)));
      }
    }

    mount(
      resultsNode,
      el('p', { class: 'muted results-count', text: heading }),
      sections.length ? sections : emptyState()
    );
  }

  function emptyState() {
    return el(
      'div',
      { class: 'panel empty-state compact' },
      el('p', {
        class: 'muted',
        text: 'Nothing matched. Try fewer words — or describe the problem in a session and let the engine surface it.',
      })
    );
  }

  syncChips();
  renderResults();

  mount(
    app,
    el(
      'section',
      { class: 'narrow wide' },
      el('h1', { text: 'Knowledge base' }),
      el('p', {
        class: 'lede',
        text: 'Battle-tested techniques for life problems and decisions — plus a coding reference split into hardware (Raspberry Pi, Arduino, electronics) and software (JavaScript, Python, Java, …), each entry with its actual fix.',
      }),
      el('div', { class: 'toolbar' }, domainChips, searchInput),
      kindRow,
      topicRow,
      langRow,
      resultsNode
    )
  );
}
