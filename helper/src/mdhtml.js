/**
 * Minimal Markdown -> HTML for AI chat replies.
 * Escapes everything first, so model output can never inject markup.
 * Supported: code fences, headings, hr, blockquotes, ul/ol, bold, italic,
 * inline code, links, and a small LaTeX subset for math/science equations
 * (`$…$` inline, `$$…$$` on a line of its own).
 */

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// --- Math: a small LaTeX subset ---------------------------------------------
// Everything reaching these builders has already been through escapeHtml, so
// there is no raw '<' or '&' to worry about — we only ever *add* markup.

const SYMBOLS = {
  // Greek (lowercase)
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ',
  nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ',
  phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  // Greek (uppercase)
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
  Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // Operators
  times: '×', div: '÷', cdot: '·', pm: '±', mp: '∓', ast: '∗',
  leq: '≤', geq: '≥', neq: '≠', approx: '≈', equiv: '≡', propto: '∝',
  sim: '∼', cong: '≅', ll: '≪', gg: '≫',
  // Arrows & relations
  rightarrow: '→', to: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  rightleftharpoons: '⇌', uparrow: '↑', downarrow: '↓', mapsto: '↦',
  xrightarrow: '→ ', xleftarrow: '← ', // the label group that follows reads as "→ label"
  // Sets, logic, calculus
  infty: '∞', partial: '∂', nabla: '∇', forall: '∀', exists: '∃',
  in: '∈', notin: '∉', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩',
  emptyset: '∅', sum: '∑', prod: '∏', int: '∫', oint: '∮',
  // Misc
  degree: '°', circ: '°', ldots: '…', cdots: '⋯', angle: '∠',
  perp: '⊥', parallel: '∥', bullet: '•', dots: '…',
};

const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'log', 'ln', 'lg', 'exp', 'lim', 'min', 'max', 'sup', 'inf',
  'det', 'gcd', 'mod', 'arg', 'deg',
]);

/** Commands that carry no visible meaning — swallowed instead of printed. */
const DROP = new Set([
  'quad', 'qquad', 'displaystyle', 'textstyle', 'limits', 'nolimits',
  'bfseries', 'itshape', 'textbf', 'textit', 'emph', 'tag', 'label',
  'phantom', 'newline', 'hline', 'cr', 'not', 'over', 'atop',
]);

/** Reads one `{…}` group starting at `i`. Unclosed groups consume the rest. */
function readGroup(src, i) {
  if (src[i] !== '{') return [src[i] ?? '', i + 1];
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') {
      depth--;
      if (depth === 0) return [src.slice(i + 1, j), j + 1];
    }
  }
  return [src.slice(i + 1), src.length];
}

/**
 * Converts the supported LaTeX subset to HTML. Unknown commands degrade to
 * their plain letters, so an unsupported formula stays readable instead of
 * showing raw backslashes.
 * @param {string} src already-escaped LaTeX
 * @returns {string} HTML
 */
export function renderLatex(src) {
  let out = '';
  let i = 0;

  while (i < src.length) {
    const ch = src[i];

    if (ch === '\\') {
      const match = /^\\([a-zA-Z]+)/.exec(src.slice(i));
      if (!match) { i++; continue; } // \, \; \! and friends — spacing only
      const cmd = match[1];
      i += match[0].length;

      if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
        const [num, afterNum] = readGroup(src, i);
        const [den, afterDen] = readGroup(src, afterNum);
        i = afterDen;
        out += `<span class="frac"><span class="frac-num">${renderLatex(num)}</span><span class="frac-den">${renderLatex(den)}</span></span>`;
        continue;
      }
      if (cmd === 'sqrt') {
        let index = '';
        if (src[i] === '[') {
          const end = src.indexOf(']', i + 1);
          index = src.slice(i + 1, end < 0 ? src.length : end);
          i = end < 0 ? src.length : end + 1;
        }
        const [body, afterBody] = readGroup(src, i);
        i = afterBody;
        out += index
          ? `<span class="sqrt"><span class="sqrt-idx">${renderLatex(index)}</span>${renderLatex(body)}</span>`
          : `<span class="sqrt">${renderLatex(body)}</span>`;
        continue;
      }
      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'operatorname' || cmd === 'mathbf' || cmd === 'mathit' || cmd === 'mathbb') {
        const [body, afterBody] = readGroup(src, i);
        i = afterBody;
        const cls = cmd === 'mathit' ? 'eq-it' : cmd === 'mathbf' || cmd === 'mathbb' ? 'eq-bf' : 'eq-text';
        out += `<span class="${cls}">${renderLatex(body)}</span>`;
        continue;
      }
      if (cmd === 'left' || cmd === 'right') {
        while (src[i] === ' ') i++;
        if (src[i] === '&') {
          const entity = /^&[a-zA-Z]+;/.exec(src.slice(i));
          if (entity) { out += entity[0]; i += entity[0].length; continue; }
        }
        if (src[i] !== undefined) { out += src[i]; i++; }
        continue;
      }
      if (cmd === 'begin' || cmd === 'end') {
        const [, afterEnv] = readGroup(src, i); // swallow {aligned} etc.
        i = afterEnv;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(SYMBOLS, cmd)) { out += SYMBOLS[cmd]; continue; }
      if (FUNCTIONS.has(cmd)) { out += `<span class="eq-fn">${cmd}</span>`; continue; }
      if (DROP.has(cmd)) continue;
      out += cmd; // unknown command: keep the name readable, drop the backslash
      continue;
    }

    if (ch === '^' || ch === '_') {
      const tag = ch === '^' ? 'sup' : 'sub';
      i++;
      let body;
      if (src[i] === '{') {
        const [group, afterGroup] = readGroup(src, i);
        body = group;
        i = afterGroup;
      } else if (src[i] === '\\') {
        const cmd = /^\\([a-zA-Z]+)/.exec(src.slice(i));
        const len = cmd ? cmd[0].length : 1;
        body = src.slice(i, i + len); // `^\alpha` → superscript the command
        i += len;
      } else {
        body = src[i] ?? '';
        i++;
      }
      out += `<${tag}>${renderLatex(body)}</${tag}>`;
      continue;
    }

    if (ch === '{' || ch === '}') { i++; continue; } // grouping we already used
    out += ch;
    i++;
  }

  return out;
}

// `$…$` inline (no spaces hugging the delimiters, so "$5 and $10" stays text)
// and `$$…$$` anywhere in a paragraph.
const INLINE_MATH = /\$\$([^$]+)\$\$|\$(?!\s)([^$\n]*?\S)\$/g;

/** Renders `$…$` / `$$…$$` inside a single Markdown inline run. */
function inlineMath(text) {
  return text.replace(INLINE_MATH, (_, display, single) => {
    const html = renderLatex((display ?? single).trim()).trim();
    return display !== undefined ? `<span class="eq-display">${html}</span>` : `<span class="eq">${html}</span>`;
  });
}

function inline(src) {
  // Inline code first so its contents survive the other passes untouched —
  // that includes the math pass, where `$x$` inside backticks must stay literal.
  const withCode = String(src).replace(/`([^`]+)`/g, (_, code) => `<code>${code}</code>`);
  return withCode
    .split(/(<code>[\s\S]*?<\/code>)/g)
    .map((part, index) => (index % 2 ? part : inlineText(part)))
    .join('');
}

function inlineText(src) {
  let out = inlineMath(src);
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener noreferrer" target="_blank">$1</a>');
  return out;
}

function listBlock(lines, ordered) {
  const items = lines.map((l) => l.replace(ordered ? /^\d+\.\s+/ : /^[-*+]\s+/, ''));
  const tag = ordered ? 'ol' : 'ul';
  return `<${tag}>${items.map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`;
}

/** Renders Markdown to safe HTML. */
export function mdToHtml(markdown) {
  const src = escapeHtml(String(markdown ?? ''));

  // 1. Pull out fenced code blocks so nothing inside them is processed.
  const fences = [];
  let text = src.replace(/```[a-zA-Z]*\n?([\s\S]*?)```/g, (_, code) => {
    fences.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
    return `\u0000FENCE${fences.length - 1}\u0000`;
  });

  const blocks = [];
  const lines = text.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (/^\u0000FENCE\d+\u0000$/.test(line.trim())) {
      blocks.push(line.trim());
      i++;
      continue;
    }
    const trimmed = line.trim();
    if (trimmed.startsWith('$$')) {
      // Display equation: `$$…$$` on one line, or opening/closing lines around
      // a few lines of LaTeX (aligned rows are joined with a space).
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        blocks.push(`<div class="eq-display">${renderLatex(trimmed.slice(2, -2).trim()).trim()}</div>`);
        i++;
        continue;
      }
      const buf = [trimmed.slice(2)];
      i++;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        buf.push(lines[i].trim());
        i++;
      }
      if (i < lines.length) {
        buf.push(lines[i].trim().replace(/\$\$$/, ''));
        i++;
      }
      blocks.push(`<div class="eq-display">${renderLatex(buf.join(' ').trim()).trim()}</div>`);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      blocks.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      blocks.push('<hr />');
      i++;
      continue;
    }
    if (line.startsWith('&gt; ')) {
      const quote = [];
      while (i < lines.length && lines[i].startsWith('&gt; ')) {
        quote.push(lines[i].slice(5));
        i++;
      }
      blocks.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`);
      continue;
    }

    const isUl = /^[-*+]\s+/.test(line);
    const isOl = /^\d+\.\s+/.test(line);
    if (isUl || isOl) {
      const group = [];
      while (i < lines.length && (/^[-*+]\s+/.test(lines[i]) || /^\d+\.\s+/.test(lines[i]))) {
        group.push(lines[i]);
        i++;
      }
      blocks.push(listBlock(group, isOl));
      continue;
    }

    const para = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s/.test(lines[i]) &&
      !/^[-*+]\s+/.test(lines[i]) &&
      !/^\d+\.\s+/.test(lines[i]) &&
      !/^&gt; /.test(lines[i]) &&
      !lines[i].trim().startsWith('$$') &&
      !/^\u0000FENCE\d+\u0000$/.test(lines[i].trim())
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(`<p>${inline(para.join(' '))}</p>`);
  }

  return blocks
    .map((b) => (b.startsWith('\u0000FENCE') ? fences[Number(b.match(/\d+/)[0])] : b))
    .join('\n');
}
