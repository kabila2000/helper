import { everydayEntries } from './everyday.js';
import { decisionEntries } from './decision.js';
import { codingEntries } from './coding.js';
import { hardwareEntries } from './hardware.js';

export const knowledge = [
  ...everydayEntries,
  ...decisionEntries,
  ...codingEntries,
  ...hardwareEntries,
];

export const DOMAIN_LABELS = {
  everyday: 'Everyday',
  decision: 'Decision',
  coding: 'Coding',
};

/** Coding splits into hardware and everything that runs on a machine. */
export const KIND_LABELS = {
  hardware: 'Hardware',
  software: 'Software',
};

/** `kind` defaults to software so existing entries need no extra field. */
export function kindOf(entry) {
  return entry.kind === 'hardware' ? 'hardware' : 'software';
}

/** Hardware topics, in display order. */
export const HW_TOPIC_ORDER = ['raspberry-pi', 'arduino', 'electronics', 'hardware-general'];

export const HW_TOPIC_LABELS = {
  'raspberry-pi': 'Raspberry Pi',
  arduino: 'Arduino',
  electronics: 'Electronics & GPIO',
  'hardware-general': 'General hardware',
};

/** Languages/technologies software entries are grouped by, in display order. */
export const LANG_ORDER = [
  'javascript',
  'typescript',
  'react',
  'python',
  'java',
  'git',
  'http',
  'env',
  'general',
];

export const LANG_LABELS = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  react: 'React',
  python: 'Python',
  java: 'Java',
  git: 'Git',
  http: 'HTTP & Network',
  env: 'Environment',
  general: 'General',
};

/**
 * Groups software coding entries by language in display order.
 * Hardware entries are excluded — use groupByHardwareTopic for those.
 * @param {Array} entries
 * @returns {Array<{lang: string, label: string, entries: Array}>}
 */
export function groupByLang(entries) {
  const buckets = new Map();
  for (const entry of entries) {
    if (entry.domain !== 'coding' || kindOf(entry) !== 'software') continue;
    const lang = entry.lang || 'general';
    if (!buckets.has(lang)) buckets.set(lang, []);
    buckets.get(lang).push(entry);
  }
  return LANG_ORDER.filter((lang) => buckets.has(lang)).map((lang) => ({
    lang,
    label: LANG_LABELS[lang] || lang,
    entries: buckets.get(lang),
  }));
}

/**
 * Groups hardware entries by topic (Raspberry Pi, Arduino, …).
 * @param {Array} entries
 * @returns {Array<{topic: string, label: string, entries: Array}>}
 */
export function groupByHardwareTopic(entries) {
  const buckets = new Map();
  for (const entry of entries) {
    if (entry.domain !== 'coding' || kindOf(entry) !== 'hardware') continue;
    const topic = entry.topic || 'hardware-general';
    if (!buckets.has(topic)) buckets.set(topic, []);
    buckets.get(topic).push(entry);
  }
  return HW_TOPIC_ORDER.filter((t) => buckets.has(t)).map((topic) => ({
    topic,
    label: HW_TOPIC_LABELS[topic] || topic,
    entries: buckets.get(topic),
  }));
}

/** Human label for wherever an entry is shown: topic for hardware, language for software. */
export function entryGroupLabel(entry) {
  if (entry.domain !== 'coding') return DOMAIN_LABELS[entry.domain] || entry.domain;
  if (kindOf(entry) === 'hardware') return HW_TOPIC_LABELS[entry.topic || 'hardware-general'] || 'Hardware';
  return LANG_LABELS[entry.lang || 'general'] || 'General';
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'at', 'for', 'with',
  'is', 'am', 'are', 'be', 'been', 'it', 'its', 'this', 'that', 'these', 'those',
  'i', 'me', 'my', 'we', 'our', 'you', 'your', 'he', 'she', 'they', 'them',
  'when', 'why', 'how', 'what', 'which', 'who', 'whom', 'from', 'by', 'as', 'if',
  'then', 'than', 'so', 'because', 'into', 'about', 'up', 'down', 'out', 'not', 'no',
  // Generic words in every error message: they match everything and rank nothing.
  'error', 'errors', 'type', 'cannot', 'reading', 'properties', 'property',
  'exception', 'failed', 'failure', 'warning',
]);

/**
 * Lowercased alphanumeric tokens, minus stop words, length >= 2.
 * CamelCase is split ("InvoiceList" -> "invoice list") while the joined form
 * is kept too, so "TypeError" still matches the keyword "typeerror".
 */
export function tokenize(input) {
  const original = String(input || '');
  const withSplits = original
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2') // InvoiceList -> Invoice List
    .replace(/([A-Za-z])(\d)/g, '$1 $2');

  const collect = (s) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9_.]+/g)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  return [...new Set([...collect(original), ...collect(withSplits)])];
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word match (with optional plural), so "at" never matches "request". */
function wordMatch(haystack, token) {
  if (token.length < 3) return false;
  const re = new RegExp(`\\b${escapeRegExp(token)}s?\\b`);
  return re.test(haystack);
}

function bodyOf(entry) {
  return [entry.summary, entry.symptom, entry.cause, entry.fix]
    .filter(Boolean)
    .join(' ');
}

/**
 * Scores one entry against query tokens.
 * Exact keywords weigh most, then partial keywords, then title and body words.
 * Exact keyword phrases inside the query get a bonus (great for raw error
 * messages). Results below MIN_SCORE are treated as noise and filtered out.
 */
export function scoreEntry(entry, tokens, rawQuery = '') {
  const keywords = (entry.keywords || []).map((k) => k.toLowerCase());
  const title = String(entry.title || '').toLowerCase();
  const body = bodyOf(entry).toLowerCase();
  const query = String(rawQuery || '').toLowerCase();

  let score = 0;
  for (const token of tokens) {
    if (keywords.includes(token)) score += 3;
    else if (token.length >= 4 && keywords.some((k) => k.split(/\s+/).includes(token))) score += 2;
    else if (token.length >= 4 && keywords.some((k) => k.includes(token))) score += 1;
    else if (wordMatch(title, token)) score += 2;
    else if (wordMatch(body, token)) score += 1;
  }

  for (const k of keywords) {
    if (k.length >= 6 && query.includes(k)) score += 4;
  }

  return score;
}

/** Minimum score for a result to count as a real match. */
export const MIN_SCORE = 3;

/**
 * Ranked knowledge search.
 * With no query tokens this is a browse listing (optionally domain- and
 * language-filtered). A `lang` filter implies the coding domain and only
 * matches software entries — hardware has topics, not languages.
 * @param {string} query
 * @param {{domain?: string, lang?: string, limit?: number}} [options]
 */
export function search(query, { domain, lang, limit = 8 } = {}) {
  const tokens = tokenize(query);
  let pool = domain ? knowledge.filter((e) => e.domain === domain) : knowledge;
  if (lang) {
    pool = pool.filter((e) => e.domain === 'coding' && kindOf(e) === 'software' && (e.lang || 'general') === lang);
  }
  if (!tokens.length) return pool.slice(0, limit);

  return pool
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens, query) }))
    .filter((r) => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, limit)
    .map((r) => ({ ...r.entry, score: r.score }));
}

/** Match an error message against coding knowledge. */
export function diagnose(errorText, lang) {
  if (!String(errorText || '').trim()) return [];
  return search(errorText, { domain: 'coding', lang, limit: 5 });
}

export function getEntry(id) {
  return knowledge.find((e) => e.id === id) || null;
}

export function byDomain(domain) {
  return knowledge.filter((e) => e.domain === domain);
}
