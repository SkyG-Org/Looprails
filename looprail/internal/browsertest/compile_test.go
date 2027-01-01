package browsertest

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
)

func TestCompileChecksTestkit(t *testing.T) {
	t.Parallel()
	js := CompileChecks(t, "../front/ts/testkit")
	for _, want := range []string{"looprailTest", "MockEventSource", "installGuard", "runCheck", "byTest", "until"} {
		if !strings.Contains(js, want) {
			t.Errorf("compiled testkit missing %q", want)
		}
	}
	if strings.Contains(js, "Typed DOM query") {
		t.Error("compiled testkit retained comments despite removeComments: true")
	}
}

func TestCompileChecksConsumerAndRejectsStrictErrors(t *testing.T) {
	t.Parallel()
	tsc := lookTSC(t)
	testkitDir, err := filepath.Abs("../front/ts/testkit")
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	relTestkit, err := filepath.Rel(dir, testkitDir)
	if err != nil {
		t.Fatal(err)
	}
	tsconfigJSON := `{
  "compilerOptions": {
    "strict": true,
    "target": "es2020",
    "lib": ["es2020", "dom", "dom.iterable"],
    "types": [],
    "noEmit": true,
    "newLine": "lf",
    "removeComments": true,
    "noEmitOnError": true
  },
  "include": ["**/*.ts", "` + filepath.ToSlash(relTestkit) + `/**/*.ts"]
}
`
	writeTestFile(t, filepath.Join(dir, "tsconfig.json"), tsconfigJSON)
	writeTestFile(t, filepath.Join(dir, "alpha.ts"), "looprailTest.check(true, 'alpha-marker');\n")
	writeTestFile(t, filepath.Join(dir, "beta.ts"), "looprailTest.check(true, 'beta-marker');\n")

	alpha := CompileChecks(t, dir, "alpha.ts")
	if !strings.Contains(alpha, "looprailTest") || !strings.Contains(alpha, "alpha-marker") {
		t.Errorf("alpha output missing testkit or alpha script:\n%s", alpha)
	}
	if strings.Contains(alpha, "beta-marker") {
		t.Error("alpha output unexpectedly included beta.ts")
	}

	beta := CompileChecks(t, dir, "beta.ts")
	if !strings.Contains(beta, "beta-marker") || strings.Contains(beta, "alpha-marker") {
		t.Errorf("beta output wrong:\n%s", beta)
	}

	// No compiled .js outputs are written into the source directory.
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".js") {
			t.Errorf("unexpected emitted file in source dir: %s", e.Name())
		}
	}

	// Strict type errors fail compilation cleanly.
	badDir := t.TempDir()
	relBad, err := filepath.Rel(badDir, testkitDir)
	if err != nil {
		t.Fatal(err)
	}
	writeTestFile(t, filepath.Join(badDir, "tsconfig.json"), strings.ReplaceAll(tsconfigJSON, filepath.ToSlash(relTestkit), filepath.ToSlash(relBad)))
	writeTestFile(t, filepath.Join(badDir, "bad.ts"), "const x: number = 'not a number';\nvoid x;\n")
	if _, err := buildSuite(tscCompiler(tsc), badDir); err == nil {
		t.Error("buildSuite passed a strict type error")
	}
}

func TestTestkitHelpersInNode(t *testing.T) {
	t.Parallel()
	node, err := exec.LookPath("node")
	if err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("node not found; nix develop provides it")
		}
		t.Skip("node not found; run the test in nix develop")
	}
	js := CompileChecks(t, "../front/ts/testkit")
	dir := t.TempDir()
	kitFile := filepath.Join(dir, "testkit.js")
	writeTestFile(t, kitFile, js)

	t.Run("pure", func(t *testing.T) {
		t.Parallel()
		specFile := filepath.Join(dir, "testkit-pure.test.js")
		writeTestFile(t, specFile, testkitNodeSpec)
		cmd := exec.CommandContext(t.Context(), node, "--no-global-search-paths", "--test", specFile)
		cmd.Env = append(os.Environ(), "LOOPRAIL_TESTKIT_JS="+kitFile)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("node --test on compiled testkit: %v\n%s", err, out)
		}
	})

	t.Run("jsdom", func(t *testing.T) {
		t.Parallel()
		modules := os.Getenv("LOOPRAIL_PAGE_MODULES")
		if modules == "" {
			if os.Getenv("CI") != "" {
				t.Fatal("LOOPRAIL_PAGE_MODULES required; enter nix develop")
			}
			t.Skip("enter nix develop for jsdom")
		}
		if !filepath.IsAbs(modules) {
			t.Fatalf("LOOPRAIL_PAGE_MODULES must be an absolute directory, got %q", modules)
		}
		specFile := filepath.Join(dir, "testkit-jsdom.test.js")
		writeTestFile(t, specFile, testkitJSDOMSpec)
		cmd := exec.CommandContext(t.Context(), node, "--no-global-search-paths", "--test", specFile)
		cmd.Env = append(os.Environ(), "LOOPRAIL_TESTKIT_JS="+kitFile)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("node --test on compiled testkit (jsdom): %v\n%s", err, out)
		}
	})
}

// A check folder's tsconfig.json leaves out what its exclude names, as
// tsc does: a folder's *<suffix> at its top alone, and its **/*<suffix> at
// any depth. An exclude of another form fails, rather than be misread.
func TestCollectSourcesLeavesOutTheExcludes(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"a.ts", "a.component.ts", "sub/b.ts", "sub/b.component.ts", "sub/c.test.ts"} {
		writeTestFile(t, filepath.Join(dir, filepath.FromSlash(name)), "")
	}
	got, err := collectSources(dir, tsconfig{Include: []string{"**/*.ts"}, Exclude: []string{"*.component.ts", "**/*.test.ts"}})
	if err != nil {
		t.Fatal(err)
	}
	var rel []string
	for _, f := range got {
		r, err := filepath.Rel(dir, f)
		if err != nil {
			t.Fatal(err)
		}
		rel = append(rel, filepath.ToSlash(r))
	}
	if want := "a.ts sub/b.component.ts sub/b.ts"; strings.Join(rel, " ") != want {
		t.Errorf("the sources are %v, want %s", rel, want)
	}
	for _, pattern := range []string{"a.ts", "sub/**", "**/legacy/*.ts", "*", "sub/*.c*.ts"} {
		if _, err := collectSources(dir, tsconfig{Include: []string{"**/*.ts"}, Exclude: []string{pattern}}); err == nil {
			t.Errorf("collectSources passed the exclude %q, which it cannot read as tsc does", pattern)
		}
	}
}

func writeTestFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

const testkitNodeSpec = `'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const kitSource = fs.readFileSync(process.env.LOOPRAIL_TESTKIT_JS, 'utf8');
vm.runInThisContext(kitSource, { filename: 'testkit.js' });
const kit = globalThis.looprailTest;

test('check passes on truthy values and throws Error on falsy values', () => {
  kit.check(true, 'should pass');
  kit.check(1, 'nonzero');
  kit.check('ok', 'nonempty');
  assert.throws(() => kit.check(false, 'failed condition'), { name: 'Error', message: 'failed condition' });
  assert.throws(() => kit.check(null, 'was null'), { name: 'Error', message: 'was null' });
});

test('until resolves with truthy value and rejects on timeout', async () => {
  let count = 0;
  const got = await kit.until(() => (++count >= 3 ? 'ready' : ''), 'ready state', 500);
  assert.equal(got, 'ready');
  await assert.rejects(
    () => kit.until(() => false, 'never arrives', 25),
    { name: 'Error', message: 'timed out waiting for never arrives' },
  );
});

test('tick and frame resolve cleanly', async () => {
  await kit.tick(5);
  let frames = 0;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (cb) => {
    frames++;
    return setTimeout(() => cb(0), 1);
  };
  try {
    await kit.frame();
    assert.equal(frames, 2);
  } finally {
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  }
});

test('installMockEventSource delivers events, tracks state, and restores', () => {
  const prev = globalThis.EventSource;
  const created = [];
  const ctrl = kit.installMockEventSource((src) => created.push(src));
  try {
    const es = new globalThis.EventSource('events?run=1');
    assert.equal(ctrl.sources.length, 1);
    assert.equal(created.length, 1);
    assert.equal(ctrl.latest('events'), ctrl.sources[0]);
    assert.equal(es.readyState, 1);

    const received = [];
    es.onmessage = (e) => received.push(['onmessage', e.data]);
    es.addEventListener('message', (e) => received.push(['listener', e.data]));
    ctrl.push('message', { type: 'snapshot', n: 1 }, /run=1/);
    assert.deepEqual(received, [
      ['onmessage', '{"type":"snapshot","n":1}'],
      ['listener', '{"type":"snapshot","n":1}'],
    ]);

    let errored = 0;
    es.onerror = () => { errored++; };
    ctrl.close('events');
    assert.equal(es.readyState, 2);
    ctrl.push('error', 'lost');
    assert.equal(errored, 1);

    assert.throws(() => ctrl.push('message', {}, 'missing'), /no MockEventSource matching missing/);
  } finally {
    ctrl.restore();
  }
  assert.equal(globalThis.EventSource, prev);
});

test('formatError normalizes errors, objects, and primitives', () => {
  assert.equal(kit.formatError(new Error('boom')), 'boom');
  assert.equal(kit.formatError({ message: 'obj msg' }), 'obj msg');
  assert.equal(kit.formatError('plain'), 'plain');
  assert.equal(kit.formatError(42), '42');
});
`

const testkitJSDOMSpec = `'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules || !path.isAbsolute(modules)) {
  throw new Error('LOOPRAIL_PAGE_MODULES must be an absolute directory');
}
const { JSDOM } = require(path.join(modules, 'jsdom'));

const kitSource = fs.readFileSync(process.env.LOOPRAIL_TESTKIT_JS, 'utf8');
vm.runInThisContext(kitSource, { filename: 'testkit.js' });
const kit = globalThis.looprailTest;

test('dom and guard helpers work in jsdom', async () => {
  const dom = new JSDOM(
    '<!doctype html><html><body>' +
      '<div data-el="panel"><button class="go">  Ship it  </button><span class="item">a</span><span class="item">b</span></div>' +
      '<div data-testid="alt">alt text</div>' +
    '</body></html>',
    { runScripts: 'outside-only' },
  );
  const ctx = dom.getInternalVMContext();
  vm.runInContext(kitSource, ctx, { filename: 'testkit.js' });
  const domKit = dom.window.looprailTest;

  const panel = domKit.byTest('panel');
  assert.equal(domKit.text('.go', panel), 'Ship it');
  assert.equal(domKit.text(domKit.byTest('alt')), 'alt text');
  assert.deepEqual(Array.from(domKit.$$('.item', panel), (el) => domKit.text(el)), ['a', 'b']);
  assert.equal(domKit.maybe('.does-not-exist'), null);
  assert.throws(() => domKit.$('.does-not-exist'), /missing element: \.does-not-exist/);
  assert.throws(() => domKit.byTest('missing'), /missing test element: missing/);

  let clicks = 0;
  domKit.$('.go', panel).addEventListener('click', () => { clicks++; });
  domKit.click('.go', panel);
  assert.equal(clicks, 1);

  const guard = domKit.installGuard(dom.window);
  dom.window.dispatchEvent(new dom.window.ErrorEvent('error', { message: 'ResizeObserver loop limit exceeded' }));
  assert.deepEqual(Array.from(guard.errors()), []);
  dom.window.dispatchEvent(new dom.window.ErrorEvent('error', { message: 'uncaught boom', lineno: 12 }));
  assert.deepEqual(Array.from(guard.errors()), ['uncaught boom at 12']);
  assert.equal(dom.window.document.body.dataset.failure, 'uncaught boom at 12');
  guard.pass();
  assert.equal(dom.window.document.body.dataset.test, undefined);
  guard.uninstall();

  // Fresh document passes cleanly through runCheck.
  const cleanDom = new JSDOM('<!doctype html><html><body><p id="ok">yes</p></body></html>', { runScripts: 'outside-only' });
  vm.runInContext(kitSource, cleanDom.getInternalVMContext(), { filename: 'testkit.js' });
  cleanDom.window.looprailTest.runCheck(async () => {
    cleanDom.window.looprailTest.check(cleanDom.window.looprailTest.text('#ok') === 'yes', 'ok text');
  });
  await kit.until(() => cleanDom.window.document.body.dataset.test === 'passed', 'clean runCheck pass', 500);
});
`

func TestScriptEndsWhereItsCodeDoes(t *testing.T) {
	t.Parallel()
	got := Script(`const s = "</script><b>"; const u = '</SCRIPT>';`)
	want := `<script>const s = "<\/script><b>"; const u = '<\/SCRIPT>';</script>`
	if got != want {
		t.Errorf("Script gave %s, want %s", got, want)
	}
}

// standIn is a compiler of id for the store's tests, so their builds start
// no tsc, and its count of runs. It writes each script as its source, as
// tsc lays them out under --outDir, and fails as tsc does, writing nothing,
// on a source marked @type-error. That tsc fails a strict error, and that
// the store keeps what tsc wrote, the tests of CompileChecks hold.
func standIn(t *testing.T, id string) (compiler, func() int) {
	t.Helper()
	var mu sync.Mutex
	runs := 0
	flag := func(args []string, name string) string {
		i := slices.Index(args, name)
		if i < 0 || i+1 >= len(args) {
			t.Fatalf("the stand-in has no %s in %v", name, args)
		}
		return args[i+1]
	}
	run := func(args ...string) ([]byte, error) {
		mu.Lock()
		runs++
		mu.Unlock()
		l, err := layoutOf(flag(args, "-p"))
		if err != nil {
			return nil, err
		}
		out := flag(args, "--outDir")
		sources := map[string][]byte{}
		for _, src := range l.impl {
			b, err := os.ReadFile(src)
			if err != nil {
				return nil, err
			}
			if strings.Contains(string(b), "@type-error") {
				return []byte(src + "(1,7): error TS2322: Type 'string' is not assignable to type 'number'."), errors.New("exit status 2")
			}
			sources[src] = b
		}
		for src, b := range sources {
			rel, err := filepath.Rel(l.rootDir, src)
			if err != nil {
				return nil, err
			}
			js := filepath.Join(out, strings.TrimSuffix(rel, ".ts")+".js")
			if err := os.MkdirAll(filepath.Dir(js), 0o755); err != nil {
				return nil, err
			}
			if err := os.WriteFile(js, b, 0o644); err != nil {
				return nil, err
			}
		}
		return nil, nil
	}
	return compiler{id: id, run: run}, func() int {
		mu.Lock()
		defer mu.Unlock()
		return runs
	}
}

// Two suites whose folders read alike once flattened, a/b_c and a_b/c,
// keep a build each in the store: neither prunes the other's, so built
// once, each is read again with no tsc run.
func TestSuitesOfLikeNamesKeepTheirOwnBuilds(t *testing.T) {
	t.Parallel()
	tsc, runs := standIn(t, "tsc")
	module := t.TempDir()
	writeTestFile(t, filepath.Join(module, "go.mod"), "module example.com/m\n")
	var dirs []string
	for _, d := range []string{"a/b_c", "a_b/c"} {
		dir := filepath.Join(module, filepath.FromSlash(d))
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		writeTestFile(t, filepath.Join(dir, "tsconfig.json"), `{"compilerOptions": {"strict": true, "target": "es2020", "lib": ["es2020"], "types": [], "noEmit": true, "noEmitOnError": true}, "include": ["**/*.ts"]}`)
		writeTestFile(t, filepath.Join(dir, "check.ts"), "const mark: string = '"+d+"';\nvoid mark;\n")
		dirs = append(dirs, dir)
	}
	if a, b := suiteName(module, dirs[0]), suiteName(module, dirs[1]); a == b {
		t.Fatalf("both suites are named %s", a)
	}
	for round, want := range []int{2, 0} {
		before := runs()
		for i, dir := range dirs {
			s, err := buildSuite(tsc, dir)
			if err != nil {
				t.Fatal(err)
			}
			if mark := []string{"a/b_c", "a_b/c"}[i]; !strings.Contains(s.checks["check.ts"], mark) {
				t.Errorf("%s gave %q", mark, s.checks["check.ts"])
			}
		}
		if got := runs() - before; got != want {
			t.Errorf("round %d ran tsc %d times, want %d", round, got, want)
		}
	}
}

// A suite's build is kept in the store of its module and read again while
// nothing it is built from changes: the compiler runs for the first build
// alone. A changed shared source, a deleted check, another option or
// another compiler builds it anew with what changed in it; a type error
// builds nothing and keeps nothing; a script changed in the store is not
// read but built again.
func TestASuiteIsBuiltOnceAndNeverStale(t *testing.T) {
	t.Parallel()
	module := t.TempDir()
	writeTestFile(t, filepath.Join(module, "go.mod"), "module example.com/m\n")
	for _, d := range []string{"kit", "checks"} {
		if err := os.MkdirAll(filepath.Join(module, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	config := func(extra string) string {
		// No DOM, so each build is cheap: it reads ES2020's declarations alone.
		return `{"compilerOptions": {"strict": true, "target": "es2020", "lib": ["es2020"], "types": [], "rootDir": "..", "noEmit": true, "newLine": "lf", "removeComments": true, "noEmitOnError": true` + extra + `}, "include": ["**/*.ts", "../kit/**/*.ts"]}`
	}
	writeTestFile(t, filepath.Join(module, "checks", "tsconfig.json"), config(""))
	writeTestFile(t, filepath.Join(module, "kit", "kit.ts"), "namespace kit { export const mark = 'kit-one'; }\n")
	writeTestFile(t, filepath.Join(module, "checks", "a.ts"), "const a: string = kit.mark + 'check-a';\nvoid a;\n")
	writeTestFile(t, filepath.Join(module, "checks", "b.ts"), "const b: string = kit.mark + 'check-b';\nvoid b;\n")
	tsc, runs := standIn(t, "tsc")
	dir := filepath.Join(module, "checks")
	build := func(what string, wantRuns int) *compiledSuite {
		t.Helper()
		before := runs()
		s, err := buildSuite(tsc, dir)
		if err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		if got := runs() - before; got != wantRuns {
			t.Errorf("%s ran tsc %d times, want %d", what, got, wantRuns)
		}
		return s
	}
	joined := func(s *compiledSuite) string { return strings.Join(s.shared, "\n") + strings.Join(s.checkOrder, ",") }

	fresh := build("the first build", 1)
	if got := joined(fresh); !strings.Contains(got, "kit-one") || !strings.Contains(got, "a.ts,b.ts") {
		t.Errorf("the first build gave %q", got)
	}
	if again := build("a build with nothing changed", 0); joined(again) != joined(fresh) || again.checks["a.ts"] != fresh.checks["a.ts"] {
		t.Error("a build with nothing changed gave other scripts")
	}

	writeTestFile(t, filepath.Join(module, "kit", "kit.ts"), "namespace kit { export const mark = 'kit-two'; }\n")
	if got := joined(build("a changed shared source", 1)); !strings.Contains(got, "kit-two") || strings.Contains(got, "kit-one") {
		t.Errorf("a changed shared source gave %q", got)
	}

	if err := os.Remove(filepath.Join(module, "checks", "b.ts")); err != nil {
		t.Fatal(err)
	}
	if s := build("a deleted check", 1); strings.Join(s.checkOrder, ",") != "a.ts" {
		t.Errorf("a deleted check left %v", s.checkOrder)
	}

	writeTestFile(t, filepath.Join(module, "checks", "tsconfig.json"), config(`, "noUnusedLocals": true`))
	build("another option", 1)
	other, otherRuns := standIn(t, "another tsc")
	if _, err := buildSuite(other, dir); err != nil || otherRuns() != 1 {
		t.Errorf("another compiler: %v, %d runs, want a build of its own", err, otherRuns())
	}
	build("this compiler again, after another's build", 1)

	builds := filepath.Join(module, filepath.FromSlash(StoreDir), suiteName(module, dir))
	entries, err := os.ReadDir(builds)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Errorf("the store keeps %d builds of one suite, want the last alone", len(entries))
	}
	script := filepath.Join(builds, entries[0].Name(), "out", "checks", "a.js")
	writeTestFile(t, script, "'tampered';\n")
	if s := build("a script changed in the store", 1); strings.Contains(s.checks["a.ts"], "tampered") {
		t.Error("a script changed in the store was read")
	}
	build("the build that replaced it", 0)

	writeTestFile(t, filepath.Join(module, "checks", "a.ts"), "const n: number = 'not a number'; // @type-error\nvoid n;\n")
	if _, err := buildSuite(tsc, dir); err == nil || !strings.Contains(err.Error(), "TS2322") {
		t.Errorf("a type error: %v", err)
	}
	after, err := os.ReadDir(builds)
	if err != nil {
		t.Fatal(err)
	}
	if len(after) != 1 || after[0].Name() != entries[0].Name() {
		t.Errorf("a type error left the store holding %v, want %s alone", after, entries[0].Name())
	}
}
