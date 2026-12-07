import test from 'node:test';
import assert from 'node:assert/strict';
import { mdToHtml, escapeHtml } from '../src/mdhtml.js';

test('escapeHtml neutralises markup', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeHtml('a & b'), 'a &amp; b');
});

test('code fences survive untouched', () => {
  const html = mdToHtml('```js\nconst x = **not bold**;\nif (a < b) {}\n```');
  assert.match(html, /<pre><code>/);
  assert.match(html, /const x = \*\*not bold\*\*;/);
  assert.match(html, /a &lt; b/);
  assert.ok(!html.includes('<strong>'), 'markdown inside code must not render');
});

test('model output cannot inject HTML', () => {
  const html = mdToHtml('<img src=x onerror=alert(1)> and <b>bold?</b>');
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>'));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('renders headings, lists, emphasis and links', () => {
  const html = mdToHtml('## Fix\n\n1. Check the import\n2. Rebuild\n\nUse **guard** and `?.` [docs](https://example.com).\n\n- one\n- two');
  assert.match(html, /<h2>Fix<\/h2>/);
  assert.match(html, /<ol><li>Check the import<\/li><li>Rebuild<\/li><\/ol>/);
  assert.match(html, /<strong>guard<\/strong>/);
  assert.match(html, /<code>\?\.<\/code>/);
  assert.match(html, /<a href="https:\/\/example\.com" rel="noopener noreferrer" target="_blank">docs<\/a>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
});

test('renders blockquotes and hr', () => {
  const html = mdToHtml('> careful here\n\n---');
  assert.match(html, /<blockquote>careful here<\/blockquote>/);
  assert.match(html, /<hr \/>/);
});

test('handles empty and multiline input', () => {
  assert.equal(mdToHtml(''), '');
  assert.equal(mdToHtml(null), '');
  const html = mdToHtml('line one\nline two');
  assert.match(html, /<p>line one line two<\/p>/);
});
