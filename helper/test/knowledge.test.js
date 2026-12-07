import test from 'node:test';
import assert from 'node:assert/strict';
import {
  knowledge,
  search,
  diagnose,
  tokenize,
  getEntry,
  byDomain,
  groupByLang,
  groupByHardwareTopic,
  kindOf,
  entryGroupLabel,
  DOMAIN_LABELS,
  LANG_LABELS,
  LANG_ORDER,
  HW_TOPIC_LABELS,
  HW_TOPIC_ORDER,
} from '../src/knowledge/index.js';

test('every entry has a stable shape', () => {
  const ids = new Set();
  for (const e of knowledge) {
    assert.ok(e.id, 'has id');
    assert.ok(!ids.has(e.id), `duplicate id ${e.id}`);
    ids.add(e.id);
    assert.ok(DOMAIN_LABELS[e.domain], `${e.id} domain`);
    assert.ok(e.title, `${e.id} has a title`);
    assert.ok(e.summary || (e.symptom && e.cause), `${e.id} content`);
    assert.ok(Array.isArray(e.keywords) && e.keywords.length >= 2, `${e.id} keywords`);
    if (e.domain === 'coding') {
      assert.ok(e.fix, `${e.id} needs a fix`);
      if (kindOf(e) === 'software') {
        assert.ok(e.symptom && e.cause, `${e.id} needs symptom/cause`);
      } else {
        // Hardware: a project/how-to entry has a summary instead of a failure to diagnose.
        assert.ok(e.symptom ? e.cause : e.summary, `${e.id} needs symptom/cause or summary`);
      }
    }
  }
  assert.ok(knowledge.length >= 40, `expected a substantial library, got ${knowledge.length}`);
});

test('tokenize lowercases, dedupes and drops stop words', () => {
  const tokens = tokenize('The the Bug is NOT a bug in the loop');
  assert.ok(!tokens.includes('the'));
  assert.ok(!tokens.includes('not'));
  assert.ok(tokens.includes('bug'));
  assert.ok(tokens.includes('loop'));
  assert.equal(new Set(tokens).size, tokens.length);
});

test('diagnose matches a raw JavaScript error message', () => {
  const results = diagnose("TypeError: Cannot read properties of undefined (reading 'map')");
  assert.ok(results.length > 0);
  assert.equal(results[0].id, 'cd_undefined_read');
  assert.ok(results[0].score > 0);
});

test('diagnose matches Python and React errors', () => {
  assert.equal(diagnose("IndentationError: unexpected indent")[0].id, 'cd_py_indent');
  assert.equal(
    diagnose('Warning: Each child in a list should have a unique "key" prop')[0].id,
    'cd_react_key'
  );
});

test('diagnose ranks the true cause first and drops noise', () => {
  const results = diagnose("TypeError: Cannot read properties of undefined (reading 'map') at InvoiceList");
  assert.equal(results[0].id, 'cd_undefined_read');
  assert.ok(!results.some((r) => r.id === 'cd_cors'), 'CORS must not match a JS TypeError');
  assert.ok(!results.some((r) => r.id === 'cd_py_index'), 'Python must not match a JS TypeError');
});

test('diagnose handles garbage input gracefully', () => {
  assert.deepEqual(diagnose(''), []);
  assert.deepEqual(diagnose('qqzzxx 12345 !@#$'), []);
});

test('search respects the domain filter', () => {
  const all = search('focus', { limit: 20 });
  const everyday = search('focus', { domain: 'everyday', limit: 20 });
  assert.ok(everyday.length > 0);
  assert.ok(everyday.every((e) => e.domain === 'everyday'));
  assert.ok(all.length >= everyday.length);
});

test('search ranks exact keyword phrases above loose word overlap', () => {
  const results = search('detached head git', { domain: 'coding' });
  assert.equal(results[0].id, 'cd_git_detached');
});

test('search with no query browses everything (optionally domain-filtered)', () => {
  assert.equal(search('', { limit: 1000 }).length, knowledge.length);
  const everyday = search('', { domain: 'everyday', limit: 100 });
  assert.equal(everyday.length, byDomain('everyday').length);
  assert.ok(everyday.every((e) => e.domain === 'everyday'));
});

test('search with only a domain lists that domain', () => {
  const entries = search('', { domain: 'decision', limit: 100 });
  assert.equal(entries.length, byDomain('decision').length);
});

test('getEntry and byDomain look up entries', () => {
  assert.equal(getEntry('ev_5whys').title, 'The 5 Whys');
  assert.equal(getEntry('missing'), null);
  assert.ok(byDomain('coding').length > byDomain('decision').length);
});

test('coding splits into software (by language) and hardware (by topic)', () => {
  const coding = byDomain('coding');
  for (const e of coding) {
    const kind = kindOf(e);
    if (kind === 'software') {
      assert.ok(LANG_LABELS[e.lang], `${e.id} software needs a known lang, got "${e.lang}"`);
      assert.equal(e.kind, undefined, `${e.id} software entries leave kind unset`);
    } else {
      assert.ok(HW_TOPIC_LABELS[e.topic], `${e.id} hardware needs a known topic, got "${e.topic}"`);
      assert.equal(e.lang, undefined, `${e.id} hardware entries must not carry a lang`);
    }
    assert.ok(['hardware', 'software'].includes(kind));
    assert.ok(entryGroupLabel(e), `${e.id} has a display label`);
  }
  // Everyday/decision techniques are neither kind and are not tagged.
  for (const e of knowledge.filter((e) => e.domain !== 'coding')) {
    assert.equal(e.lang, undefined, `${e.id} should not have a lang`);
    assert.equal(e.kind, undefined, `${e.id} should not have a kind`);
    assert.equal(kindOf(e), 'software');
  }

  const hw = coding.filter((e) => kindOf(e) === 'hardware');
  const sw = coding.filter((e) => kindOf(e) === 'software');
  assert.ok(hw.length >= 15, `expected a real hardware section, got ${hw.length}`);
  assert.ok(sw.length > hw.length, 'software is the larger half');
});

test('the library covers the headline languages and hardware topics', () => {
  const sw = byDomain('coding').filter((e) => kindOf(e) === 'software');
  for (const lang of ['javascript', 'typescript', 'python', 'java', 'react', 'git']) {
    const count = sw.filter((e) => e.lang === lang).length;
    assert.ok(count >= 2, `${lang} needs at least 2 entries, has ${count}`);
  }

  const hw = byDomain('coding').filter((e) => kindOf(e) === 'hardware');
  for (const topic of ['raspberry-pi', 'arduino', 'electronics']) {
    const count = hw.filter((e) => e.topic === topic).length;
    assert.ok(count >= 2, `hardware topic ${topic} needs at least 2 entries, has ${count}`);
  }
  assert.ok(hw.every((e) => HW_TOPIC_LABELS[e.topic]));
});

test('groupByLang only groups software, by LANG_ORDER', () => {
  const groups = groupByLang(knowledge);
  const langs = groups.map((g) => g.lang);

  assert.deepEqual(langs, LANG_ORDER.filter((l) => langs.includes(l)));
  assert.ok(langs.indexOf('python') < langs.indexOf('git'), 'languages come before git/env');
  assert.ok(groups.every((g) => g.entries.every((e) => e.domain === 'coding' && kindOf(e) === 'software')));
  assert.ok(groups.every((g) => g.label === LANG_LABELS[g.lang]));

  const total = groups.reduce((sum, g) => sum + g.entries.length, 0);
  assert.equal(total, byDomain('coding').filter((e) => kindOf(e) === 'software').length);
});

test('groupByHardwareTopic groups hardware by topic in display order', () => {
  const groups = groupByHardwareTopic(knowledge);
  const topics = groups.map((g) => g.topic);

  assert.deepEqual(topics, HW_TOPIC_ORDER.filter((t) => topics.includes(t)));
  assert.ok(topics.includes('raspberry-pi') && topics.includes('arduino'));
  assert.ok(groups.every((g) => g.entries.every((e) => kindOf(e) === 'hardware')));
  assert.ok(groups.every((g) => g.label === HW_TOPIC_LABELS[g.topic]));

  const total = groups.reduce((sum, g) => sum + g.entries.length, 0);
  assert.equal(total, byDomain('coding').filter((e) => kindOf(e) === 'hardware').length);

  // Software entries are excluded.
  assert.ok(groups.every((g) => !g.entries.some((e) => e.lang)));
});

test('entryGroupLabel picks topic for hardware, language for software', () => {
  assert.equal(entryGroupLabel(getEntry('hw_pi_boot')), 'Raspberry Pi');
  assert.equal(entryGroupLabel(getEntry('hw_ard_upload')), 'Arduino');
  assert.equal(entryGroupLabel(getEntry('hw_led')), 'Electronics & GPIO');
  assert.equal(entryGroupLabel(getEntry('java_npe')), 'Java');
  assert.equal(entryGroupLabel(getEntry('cd_undefined_read')), 'JavaScript');
  assert.equal(entryGroupLabel(getEntry('ev_5whys')), 'Everyday');
});

test('search filters by language and never mixes in hardware', () => {
  const py = search('', { lang: 'python', limit: 100 });
  assert.ok(py.length >= 5);
  assert.ok(py.every((e) => e.lang === 'python'));

  const java = search('', { lang: 'java', limit: 100 });
  assert.ok(java.length >= 6);
  assert.ok(java.every((e) => e.lang === 'java'));

  // A language filter implies the coding domain and the software kind.
  assert.ok(py.every((e) => e.domain === 'coding' && kindOf(e) === 'software'));
});

test('hardware is searchable and diagnosable like software', () => {
  const boot = search('raspberry pi will not boot', { domain: 'coding' });
  assert.equal(boot[0].id, 'hw_pi_boot');

  const upload = diagnose('avrdude stk500_recv(): programmer is not responding');
  assert.equal(upload[0].id, 'hw_ard_upload');

  const port = diagnose('error opening /dev/ttyUSB0: permission denied');
  assert.ok(port.some((r) => r.id === 'hw_serial_permission'));

  // A hardware query never surfaces language-only entries first.
  const led = search('LED does not light up', { domain: 'coding' });
  assert.equal(led[0].id, 'hw_led');
});

test('diagnose recognises Java and TypeScript errors', () => {
  assert.equal(diagnose('java.lang.NullPointerException at com.app.Main.main(Main.java:42)')[0].id, 'java_npe');
  assert.equal(diagnose('ConcurrentModificationException during forEach')[0].id, 'java_concurrent_mod');
  assert.equal(
    diagnose("Type 'string' is not assignable to type 'number'. ts(2322)")[0].id,
    'cd_ts_assignable'
  );
  assert.equal(diagnose("Object is possibly 'undefined'. ts(2532)")[0].id, 'cd_ts_possibly_undefined');
});
