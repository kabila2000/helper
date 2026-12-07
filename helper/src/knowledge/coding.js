export const codingEntries = [
  {
    id: 'cd_undefined_read',
    domain: 'coding',
    lang: 'javascript',
    title: "TypeError: Cannot read properties of undefined (reading 'x')",
    symptom: "JS/TS throws `Cannot read properties of undefined (reading 'map')` (or null).",
    cause:
      'A value you expected to exist is undefined: an async result read too early, a wrong object key, `.find()` returning nothing, a destructured property that is not there, or data shaped differently than the code assumes.',
    fix:
      'Guard the access (`value?.map(...)` or an early return), then find why it is undefined: log the actual payload, check the key spelling, and await the promise before reading it.',
    keywords: ['undefined', 'null', 'cannot read properties', 'not a function', 'optional chaining', 'guard', 'typerror', 'typeerror'],
  },
  {
    id: 'cd_not_a_function',
    domain: 'coding',
    lang: 'javascript',
    title: 'TypeError: X is not a function',
    symptom: 'Calling something that the runtime does not consider callable.',
    cause:
      'Typo in the name, importing a default when the module exports named (or vice versa), calling a method that exists on a different type, or a function shadowed by a variable of the same name.',
    fix:
      'Check the import/export shape first, then verify the value’s type at the call site (`console.log(typeof x, x)`). Watch for circular imports yielding undefined.',
    keywords: ['not a function', 'is not a function', 'import', 'export', 'undefined', 'call', 'method'],
  },
  {
    id: 'cd_ref_error',
    domain: 'coding',
    lang: 'javascript',
    title: 'ReferenceError: X is not defined',
    symptom: 'A name does not exist at all in the current scope.',
    cause:
      'Missing import, typo/casing, using a variable before declaration (temporal dead zone), or referencing a variable that only exists in another file/scope.',
    fix:
      'Confirm the declaration exists and is imported; check spelling and case (JS is case-sensitive); make sure the file is actually part of the build.',
    keywords: ['referenceerror', 'not defined', 'not declared', 'scope', 'import', 'hoisting', 'tdz'],
  },
  {
    id: 'cd_module_not_found',
    domain: 'coding',
    lang: 'javascript',
    title: 'Error: Cannot find module / Module not found',
    symptom: 'Bundler or Node cannot resolve an import path.',
    cause:
      'Package not installed, wrong relative path (missing `./`), missing file extension in ESM, a directory import without an entry file, or a `exports` field that blocks the subpath.',
    fix:
      'Reinstall (`npm install`), verify the path and casing, import the exact subpath the package documents, and check for a stale `node_modules`/lockfile mismatch.',
    keywords: ['cannot find module', 'module not found', 'import', 'resolve', 'path', 'npm install', 'package', 'exports'],
  },
  {
    id: 'cd_stack_overflow',
    domain: 'coding',
    lang: 'javascript',
    title: 'RangeError: Maximum call stack size exceeded',
    symptom: 'The call stack grows until the engine gives up.',
    cause:
      'Infinite recursion: a function that calls itself without reaching a base case, or a getter/JSON stringify cycle that loops forever.',
    fix:
      'Add and test the base case; check for self-reference in object graphs; if using `toJSON`/serialisation, break the cycle.',
    keywords: ['stack', 'recursion', 'infinite', 'maximum call stack', 'rangeerror', 'loop', 'base case'],
  },
  {
    id: 'cd_syntax',
    domain: 'coding',
    lang: 'javascript',
    title: 'SyntaxError: Unexpected token',
    symptom: 'The parser cannot make sense of the source before any code runs.',
    cause:
      'Missing brace/bracket/paren, unquoted key, JSX in a file the toolchain does not transpile, or parsing a non-JSON string with `JSON.parse`.',
    fix:
      'Read the reported line and the line before it; run the file through a formatter to find the unbalanced bracket; confirm the file extension matches the toolchain.',
    keywords: ['syntaxerror', 'unexpected token', 'parse', 'json', 'brace', 'bracket', 'jsx', 'unexpected end of json'],
  },
  {
    id: 'cd_react_hook_call',
    domain: 'coding',
    lang: 'react',
    title: 'React: Invalid hook call',
    symptom: '“Hooks can only be called inside the body of a function component” or “Invalid hook call”.',
    cause:
      'Calling a hook outside a component, calling hooks conditionally, or two copies of React (duplicate dependency / mixed versions) breaking the dispatcher.',
    fix:
      'Move the hook into the component body, remove conditionals around hooks, and deduplicate React (`npm ls react`, reinstall, check for nested `node_modules/react`).',
    keywords: ['react', 'hook', 'invalid hook call', 'hooks can only be called', 'usestate', 'usereducer', 'duplicate react'],
  },
  {
    id: 'cd_react_hook_order',
    domain: 'coding',
    lang: 'react',
    title: 'React: Rendered more hooks than during the previous render',
    symptom: 'Hook count changes between renders, so React throws.',
    cause:
      'Hooks inside an `if`, early `return`, or loop — the number of hooks must be identical on every render of the same component.',
    fix:
      'Move all hooks to the top level of the component, before any early return; compute conditional values after the hooks, not around them.',
    keywords: ['react', 'hooks', 'rendered more hooks', 'hook order', 'conditional hook', 'early return'],
  },
  {
    id: 'cd_react_key',
    domain: 'coding',
    lang: 'react',
    title: 'React: Each child in a list should have a unique "key" prop',
    symptom: 'Warning when rendering an array of elements.',
    cause:
      'Using the array index as the key while reordering/filtering, or omitting keys entirely. React cannot tell items apart, so state attaches to the wrong row.',
    fix:
      'Use a stable, unique id from your data (`item.id`). Avoid index keys when the list can change order.',
    keywords: ['react', 'key prop', 'unique key', 'index key', 'array index', 'reordering'],
  },
  {
    id: 'cd_react_loop',
    domain: 'coding',
    lang: 'react',
    title: 'Infinite re-render / useEffect loop',
    symptom: 'The component re-renders forever, or the effect fires on every keystroke.',
    cause:
      'The effect sets state that re-triggers the effect, an un-memoised object/array in the dependency array, or a dependency that changes identity every render.',
    fix:
      'Guard the effect with a real condition, move the computation out of the effect, memoise or primitive-ise dependencies, and fix the dependency array to what the effect actually uses.',
    keywords: ['react', 'useeffect', 'infinite', 'rerender', 're-render', 'loop', 'dependency array', 'deps'],
  },
  {
    id: 'cd_react_stale',
    domain: 'coding',
    lang: 'react',
    title: 'Stale closure / wrong value inside a callback',
    symptom: 'A timer, event handler, or async callback always sees the old state.',
    cause:
      'The function captured a render’s variables; state updates do not mutate that snapshot.',
    fix:
      'Use the functional updater (`setState(prev => ...)`), re-create the callback when deps change, or read through a ref (`ref.current`).',
    keywords: ['stale', 'closure', 'old state', 'setinterval', 'timeout', 'callback', 'captured', 'async'],
  },
  {
    id: 'cd_race',
    domain: 'coding',
    lang: 'javascript',
    title: 'Race condition between async operations',
    symptom: 'Results arrive out of order; the UI or cache shows the wrong response.',
    cause:
      'Two requests in flight and the slower one resolves last, overwriting fresh data.',
    fix:
      'Ignore stale responses (request id / `AbortController`), serialise the calls, or cancel the previous request when a new one starts.',
    keywords: ['race', 'async', 'await', 'order', 'abort', 'concurrent', 'promise', 'out of order'],
  },
  {
    id: 'cd_ts_assignable',
    domain: 'coding',
    lang: 'typescript',
    title: "TypeScript: Type 'X' is not assignable to type 'Y'",
    symptom: 'The compiler rejects a value whose type does not match the declared target.',
    cause:
      'A wider type flowing into a narrower slot: `string | undefined` into `string`, a readonly array into a mutable one, an object literal with extra/missing properties, or a callback parameter typed the wrong way round.',
    fix:
      'Fix the type at the source instead of casting: narrow with a guard, type the callback parameter, use `as const` for literals, and reserve `as` for values you have genuinely validated.',
    keywords: ['typescript', 'not assignable', 'assignable to type', 'is not assignable to type', 'ts2322', 'readonly', 'narrowing', 'type mismatch'],
  },
  {
    id: 'cd_ts_possibly_undefined',
    domain: 'coding',
    lang: 'typescript',
    title: "TypeScript: Object is possibly 'undefined'",
    symptom: "TS2532/TS18048 — you may be reading a property of a possibly-undefined value.",
    cause:
      '`strictNullChecks` is on and the value genuinely can be missing: an unchecked `.find()`, an index signature access, a `Map.get()`, or an optional field.',
    fix:
      'Guard before use (`if (!x) return;`), use optional chaining (`x?.y`), or narrow with a type predicate. Only use `!` when you can prove the invariant.',
    keywords: ['typescript', 'possibly undefined', 'possibly null', 'is possibly \'undefined\'', 'strictnullchecks', 'optional chaining', 'ts2532', 'narrow'],
  },
  {
    id: 'cd_ts_property',
    domain: 'coding',
    lang: 'typescript',
    title: "TypeScript: Property 'x' does not exist on type 'Y'",
    symptom: 'TS2339 — the compiler cannot see a member you are sure exists.',
    cause:
      'A typo or casing mismatch, the interface describing a different shape than the runtime object, a union where only one member has the property, or a missing module augmentation.',
    fix:
      'Read the declared type (hover the variable), check spelling, narrow the union first (`if ("x" in obj)`), or extend the interface where the shape really does include it.',
    keywords: ['typescript', 'does not exist on type', 'ts2339', 'interface', 'union', 'typo', 'shape'],
  },
  {
    id: 'cd_ts_argument',
    domain: 'coding',
    lang: 'typescript',
    title: 'TypeScript: Argument of type … is not assignable to parameter',
    symptom: 'TS2345 — a call site passes something the signature rejects.',
    cause:
      'A function type mismatch (parameter bivariance), passing `string | undefined` where `string` is required, `number` where `string` is expected after form input, or a generic inferred too narrowly.',
    fix:
      'Hover the parameter to see the expected signature, convert at the boundary (`Number(x)`, `x ?? ""`), and type API responses so the compiler checks them once, at the edge.',
    keywords: ['typescript', 'argument of type', 'parameter', 'ts2345', 'signature', 'generic', 'conversion'],
  },
  {
    id: 'cd_py_indent',
    domain: 'coding',
    lang: 'python',
    title: 'Python: IndentationError',
    symptom: 'The interpreter refuses the block structure.',
    cause:
      'Mixed tabs and spaces, an indented line after a block ended, or a missing colon on the header line.',
    fix:
      'Use four spaces consistently (configure your editor), add the missing `:`, and re-indent the whole block to one level.',
    keywords: ['python', 'indentationerror', 'indent', 'tab', 'spaces', 'colon', 'unexpected indent'],
  },
  {
    id: 'cd_py_name',
    domain: 'coding',
    lang: 'python',
    title: 'Python: NameError: name X is not defined',
    symptom: 'A variable or function name does not exist at that point.',
    cause:
      'Typo, wrong scope, a definition that runs later (or not at all), or a missing import.',
    fix:
      'Check spelling/case, confirm the import exists, and verify the line actually executes before the use.',
    keywords: ['python', 'nameerror', 'not defined', 'import', 'typo', 'scope'],
  },
  {
    id: 'cd_py_key',
    domain: 'coding',
    lang: 'python',
    title: 'Python: KeyError',
    symptom: 'Dictionary access failed for a key you believed existed.',
    cause:
      'The key is absent, the case/whitespace differs, or you are reading the wrong dict shape.',
    fix:
      'Inspect the keys (`print(d.keys())`), use `d.get(key, default)`, or switch to `d.setdefault` when the key is optional.',
    keywords: ['python', 'keyerror', 'dict', 'dictionary', 'missing key', 'get'],
  },
  {
    id: 'cd_py_index',
    domain: 'coding',
    lang: 'python',
    title: 'Python: IndexError: list index out of range',
    symptom: 'Accessing an index that does not exist.',
    cause:
      'Off-by-one (loop to `len(xs)` instead of `len(xs)-1`), or an empty list.',
    fix:
      'Iterate with `for x in xs` directly, guard empty collections first, and double-check loop bounds.',
    keywords: ['python', 'indexerror', 'out of range', 'off by one', 'empty list', 'len'],
  },
  {
    id: 'cd_py_none',
    domain: 'coding',
    lang: 'python',
    title: "Python: 'NoneType' is not callable / not subscriptable",
    symptom: 'You called or indexed `None`.',
    cause:
      'A function without a `return` statement returns `None`; or `.get`-style lookup returned nothing.',
    fix:
      'Return a value explicitly, guard with `if result is None:`, and remember most mutation methods (`list.append`) return `None` too.',
    keywords: ['python', 'nonetype', 'none', 'not callable', 'not subscriptable', 'return'],
  },
  {
    id: 'java_npe',
    domain: 'coding',
    lang: 'java',
    title: 'Java: NullPointerException',
    symptom: 'A method is invoked on a reference that holds `null`.',
    cause:
      'An uninitialised field, a `Map.get()` or `List.get()` that found nothing, a failed constructor assignment, a getter returning null, or autoboxing an `Integer` that is null.',
    fix:
      'Guard the reference, prefer `Optional<T>` for values that may be absent, use `Objects.requireNonNull(x, "msg")` at API boundaries, and null-check the *actual* failing line from the stack trace — not the one above it.',
    keywords: ['java', 'nullpointerexception', 'npe', 'null', 'optional', 'objects.requirenonnull'],
  },
  {
    id: 'java_cannot_find_symbol',
    domain: 'coding',
    lang: 'java',
    title: 'Java: cannot find symbol',
    symptom: 'The compiler does not recognise a class, method, or variable.',
    cause:
      'Missing `import`, a typo or wrong casing, calling a method that does not exist on that type, a classpath/dependency problem, or using a variable declared inside another scope.',
    fix:
      'Read the `symbol: variable/method/class` line, add the import, confirm the dependency is in `pom.xml`/`build.gradle`, and check that the method signature matches the overload you meant to call.',
    keywords: ['java', 'cannot find symbol', 'compile error', 'import', 'symbol', 'classpath', 'dependency'],
  },
  {
    id: 'java_index_out_of_bounds',
    domain: 'coding',
    lang: 'java',
    title: 'Java: IndexOutOfBoundsException',
    symptom: 'An index is past the end of an array, string, or list (or negative).',
    cause:
      'Off-by-one (`<= size()` instead of `< size()`), using `length` vs `size()` inconsistently, or indexing an empty collection.',
    fix:
      'Iterate with the enhanced for-loop or an index bound of `list.size()`; guard empty collections first; for sub-ranges use `subList(from, to)` where `to` is exclusive.',
    keywords: ['java', 'indexoutofbounds', 'arrayindexoutofbounds', 'off by one', 'size', 'empty list', 'bounds'],
  },
  {
    id: 'java_concurrent_mod',
    domain: 'coding',
    lang: 'java',
    title: 'Java: ConcurrentModificationException',
    symptom: 'A collection was modified while it was being iterated (or by another thread).',
    cause:
      'Removing/adding elements inside an enhanced for-loop, iterating a shared collection from multiple threads, or a plain `ArrayList`/`HashMap` used concurrently.',
    fix:
      'Use `Iterator.remove()` inside the loop, collect items to remove and delete them afterwards, iterate a copy, or switch to a concurrent collection (`CopyOnWriteArrayList`, `ConcurrentHashMap`). Stream `filter` into a new list instead of mutating in place.',
    keywords: ['java', 'concurrentmodificationexception', 'iterator', 'concurrent', 'thread', 'iterate', 'remove'],
  },
  {
    id: 'java_stack_overflow',
    domain: 'coding',
    lang: 'java',
    title: 'Java: StackOverflowError',
    symptom: 'The JVM thread stack is exhausted.',
    cause:
      'Unbounded recursion with no base case, mutual recursion between methods, or a cyclic object graph walked without a visited set. (Tail calls are not optimised in the JVM.)',
    fix:
      'Add and test the base case, convert deep recursion to an explicit stack/queue, and for cyclic graphs track visited nodes.',
    keywords: ['java', 'stackoverflowerror', 'recursion', 'base case', 'infinite', 'stack'],
  },
  {
    id: 'java_unsupported_operation',
    domain: 'coding',
    lang: 'java',
    title: 'Java: UnsupportedOperationException',
    symptom: 'A valid-looking collection call throws instead of working.',
    cause:
      '`Arrays.asList(...)` and `List.of(...)` return fixed-size lists (no `add`/`remove`), `Collections.unmodifiableList` is wrapped around it, or a `Set` rejects `add` because the element already exists.',
    fix:
      'Copy into a growable list: `new ArrayList<>(Arrays.asList(arr))`. Use `List.of` only for immutable data, and check `Set.add`’s boolean result instead of expecting an exception.',
    keywords: ['java', 'unsupportedoperationexception', 'arrays.aslist', 'immutable', 'fixed size', 'arraylist'],
  },
  {
    id: 'cd_git_conflict',
    domain: 'coding',
    lang: 'git',
    title: 'Git: merge conflict',
    symptom: '<<<<<<< HEAD markers in your files after a merge or pull.',
    cause:
      'Both branches changed the same lines, so Git refuses to choose for you.',
    fix:
      'Open each conflicted file, keep the desired lines and delete the markers (`<<<<<<<`, `=======`, `>>>>>>>`), then `git add <file>` and `git commit` (merge) or `git rebase --continue`.',
    keywords: ['git', 'merge conflict', 'conflict', 'head', 'markers', 'rebase', 'pull'],
  },
  {
    id: 'cd_git_detached',
    domain: 'coding',
    lang: 'git',
    title: 'Git: detached HEAD',
    symptom: 'You are on a commit, not a branch; new commits would be lost.',
    cause:
      'Checked out a tag, a remote branch, or a specific SHA directly.',
    fix:
      '`git switch -c my-branch` to create a branch at the current commit, or `git switch <branch>` to go back.',
    keywords: ['git', 'detached head', 'head', 'branch', 'checkout', 'switch', 'tag'],
  },
  {
    id: 'cd_unrelated_histories',
    domain: 'coding',
    lang: 'git',
    title: 'Git: refusing to merge unrelated histories',
    symptom: '`fatal: refusing to merge unrelated histories` during a pull or merge.',
    cause:
      'The two branches have no common commit — usually after re-initialising a repo, force-pushing a rewritten history, or pulling an unrelated remote.',
    fix:
      'If the histories really should join: `git pull --allow-unrelated-histories` (then resolve conflicts). If they should not, keep them separate or cherry-pick the commits you actually want.',
    keywords: ['git', 'unrelated histories', 'refusing to merge', 'no common ancestor', 'pull', 'merge', 'fatal'],
  },
  {
    id: 'cd_cors',
    domain: 'coding',
    lang: 'http',
    title: 'CORS error / No Access-Control-Allow-Origin header',
    symptom: 'The browser blocks the response; the network tab shows the request succeeded but JS cannot read it.',
    cause:
      'The server did not send CORS headers for your origin, the preflight OPTIONS failed, or credentials were sent without an exact origin match.',
    fix:
      'Add the allow-origin header on the server (exact origin, not `*` with credentials), allow the method/content-type headers, or proxy the request through your own backend.',
    keywords: ['cors', 'access-control-allow-origin', 'origin', 'preflight', 'options', 'blocked', 'fetch'],
  },
  {
    id: 'cd_404_405',
    domain: 'coding',
    lang: 'http',
    title: '404 Not Found vs 405 Method Not Allowed',
    symptom: 'Your endpoint call fails before your handler runs.',
    cause:
      '404: wrong path, missing trailing slash, wrong base URL. 405: right path, wrong HTTP verb (GET vs POST), or a route mounted under another method.',
    fix:
      'Log the full URL the client actually requests, match trailing slashes, and check the verb registered on the server. Add an Allow header check.',
    keywords: ['404', '405', 'not found', 'method not allowed', 'route', 'endpoint', 'api', 'verb'],
  },
  {
    id: 'cd_auth',
    domain: 'coding',
    lang: 'http',
    title: '401 vs 403 authentication failures',
    symptom: 'Requests are rejected as unauthorised or forbidden.',
    cause:
      '401 = not authenticated (missing/expired token, wrong scheme). 403 = authenticated but not allowed (role, scope, ownership).',
    fix:
      'For 401, refresh or re-issue the token and check the `Authorization` header format. For 403, check roles/scopes and that the resource belongs to the caller.',
    keywords: ['401', '403', 'unauthorized', 'forbidden', 'bearer token', 'jwt', 'auth header', 'permission'],
  },
  {
    id: 'cd_env_diff',
    domain: 'coding',
    lang: 'env',
    title: 'Works locally, fails in production',
    symptom: 'Only the deployed environment breaks.',
    cause:
      'Missing env var, path casing differences (macOS vs Linux), different Node/OS version, build vs dev config, a committed local config, or a stale build cache.',
    fix:
      'Diff env vars, verify file casing in every import, pin runtime versions, and do a clean rebuild. Reproduce with `NODE_ENV=production` locally.',
    keywords: ['production', 'works on my machine', 'environment', 'env', 'deploy', 'casing', 'docker', 'build'],
  },
  {
    id: 'cd_eacces',
    domain: 'coding',
    lang: 'env',
    title: 'EACCES / permission denied',
    symptom: 'Operation not permitted while reading, writing, or installing.',
    cause:
      'File or directory owned by another user (often a root-owned `node_modules`), a read-only mount, or a global npm install without write access.',
    fix:
      'Avoid `sudo`. Use a local Node version manager (nvm/fnm) so globals live in your home directory, and fix ownership: `sudo chown -R "$(id -u):$(id -g)" node_modules`.',
    keywords: ['eacces', 'permission denied', 'operation not permitted', 'npm install', 'sudo', 'ownership'],
  },
  {
    id: 'cd_eaddrinuse',
    domain: 'coding',
    lang: 'env',
    title: 'EADDRINUSE: port already in use',
    symptom: 'The server refuses to start because the port is taken.',
    cause:
      'A previous dev server is still running (often orphaned), or another process owns the port.',
    fix:
      'Find it: `lsof -i :3000` (or `netstat -ano | findstr 3000` on Windows), kill that PID, or start on another port (`PORT=3001 npm start`).',
    keywords: ['eaddrinuse', 'port already in use', 'address in use', 'port', 'dev server', 'listen'],
  },
  {
    id: 'cd_command_not_found',
    domain: 'coding',
    lang: 'env',
    title: 'command not found / not recognized as a command',
    symptom: 'The shell cannot find the executable you just typed.',
    cause:
      'The tool is not installed, not in `PATH`, installed only locally (so not global), or the shell session predates the install.',
    fix:
      'Check it exists (`which <cmd>`), run it through the project (`npx <cmd>`, `./node_modules/.bin/<cmd>`), or reopen the terminal after install. Confirm your PATH loads in non-interactive shells too.',
    keywords: ['command not found', 'not recognized', 'path', 'npx', 'not installed', 'shell'],
  },
  {
    id: 'cd_enospc',
    domain: 'coding',
    lang: 'env',
    title: 'ENOSPC / no space left on device',
    symptom: 'Writes fail with "no space left", even though the disk looks empty.',
    cause:
      'The disk is full, an inode/quota limit is exhausted, or logs and caches (Docker images, Xcode derived data, browser profiles) grew unchecked.',
    fix:
      'Check with `df -h` and `df -i` (inodes), clear caches (`npm cache clean`, Docker prune, old simulators), and rotate or truncate runaway log files.',
    keywords: ['enospc', 'no space left', 'disk full', 'quota', 'inodes', 'storage'],
  },
  {
    id: 'cd_oom',
    domain: 'coding',
    lang: 'javascript',
    title: 'JavaScript heap out of memory',
    symptom: 'The process dies with a heap allocation failure.',
    cause:
      'Unbounded growth: a cache or array that never shrinks, a listener never removed, or recursion holding references.',
    fix:
      'Profile heap usage, cap collections, remove listeners/timers, and stream large files instead of loading them whole. Raise `--max-old-space-size` only as a stopgap.',
    keywords: ['out of memory', 'heap', 'oom', 'memory', 'leak', 'crash', 'max-old-space-size'],
  },
  {
    id: 'cd_offbyone',
    domain: 'coding',
    lang: 'general',
    title: 'Off-by-one errors',
    symptom: 'Last item missing, first item duplicated, or an extra empty element.',
    cause:
      'Confusing length with last index, inclusive vs exclusive bounds, or `<=` where `<` belongs.',
    fix:
      'Write the loop as `for (let i = 0; i < xs.length; i++)`, test with a 1-element collection, and assert boundary indices explicitly.',
    keywords: ['off by one', 'boundary', 'last item', 'index', 'length', 'inclusive', 'exclusive', 'loop'],
  },
  {
    id: 'cd_nan',
    domain: 'coding',
    lang: 'javascript',
    title: 'NaN and string/number arithmetic',
    symptom: 'Totals show as NaN, or `"1" + 1` gives `"11"`.',
    cause:
      'Parsing a non-numeric string, adding form input directly, or mixing `+` with strings.',
    fix:
      'Convert explicitly (`Number(x)`, `parseFloat(x)`), guard with `Number.isNaN`, and use `-` or `*` to coerce for maths. Never trust raw form values.',
    keywords: ['nan', 'not a number', 'coerce', 'parsefloat', 'numeric coercion', 'string arithmetic', 'concatenation', 'numeric input'],
  },
];
