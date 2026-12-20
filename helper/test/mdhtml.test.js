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

// --- equations ---------------------------------------------------------------

test('inline math renders subscripts, superscripts and symbols', () => {
  const html = mdToHtml('Water is $H_2O$ and $x^2$ means $x \\times x$.');
  assert.match(html, /Water is <span class="eq">H<sub>2<\/sub>O<\/span>/);
  assert.match(html, /<span class="eq">x<sup>2<\/sup><\/span>/);
  assert.match(html, /<span class="eq">x × x<\/span>/);
});

test('display math renders fractions and square roots', () => {
  const html = mdToHtml('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
  assert.match(html, /<div class="eq-display">/);
  assert.match(html, /<span class="frac"><span class="frac-num">/);
  assert.match(html, /<span class="sqrt">/);
  assert.match(html, /<sup>2<\/sup>/);
  assert.ok(!html.includes('\\frac'), 'backslashes must not leak into the output');
});

test('multi-line display math is joined into one block', () => {
  const html = mdToHtml('$$\n6CO_2 + 6H_2O\n\\rightarrow C_6H_{12}O_6 + 6O_2\n$$');
  assert.match(html, /<div class="eq-display">6CO<sub>2<\/sub> \+ 6H<sub>2<\/sub>O → C<sub>6<\/sub>H<sub>12<\/sub>O<sub>6<\/sub> \+ 6O<sub>2<\/sub><\/div>/);
});

test('math does not run inside code, and prices stay plain text', () => {
  assert.match(mdToHtml('`$x$`'), /<code>\$x\$<\/code>/);
  assert.ok(!mdToHtml('It costs $5 and $10 today').includes('class="eq"'));
});

test('unknown LaTeX degrades to readable text, not backslashes', () => {
  const html = mdToHtml('Solve $\\foo{bar}$ and $\\bfseries x$');
  assert.ok(!html.includes('\\foo'), 'backslashes must not leak into the output');
  assert.ok(!html.includes('\\bfseries'), 'formatting-only commands are dropped');
  assert.match(html, /<span class="eq">foobar<\/span>/);
  assert.match(html, /<span class="eq">x<\/span>/);
});

test('math cannot inject markup', () => {
  const html = mdToHtml('$$<img src=x onerror=alert(1)>$$');
  assert.ok(!html.includes('<img'));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
