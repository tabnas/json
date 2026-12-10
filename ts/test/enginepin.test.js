/* Copyright (c) 2026 tabnas, MIT License */

/* enginepin.test.js — the two runtimes test against ONE set of tabnas deps.
 *
 * json ships the same grammar three times and proves they agree by running
 * every runtime over the SAME fixtures. That proof is only worth what its inputs
 * are worth: the committed lockfile resolved @tabnas/parser 0.2.0 while
 * go/go.mod required parser/go v0.8.10, so the TS half of every shared
 * fixture ran against an engine six minor versions behind the Go half, and
 * the agreement that resulted said nothing about either.
 *
 * The lockfile was also INVALID, not merely stale. It had no entry for
 * @tabnas/support even though package.json declares it, so `npm ci` failed
 * outright ("Missing: @tabnas/support@0.3.1 from lock file"), and it resolved
 * @tabnas/debug to `link: ../../debug/ts` — a path outside the repo, which
 * installs only on the machine the lockfile was written on.
 *
 * Nothing could report any of that. The devDependency ranges are all `*`, so
 * there is no version in package.json for Renovate to bump and `npm i` keeps
 * whatever the lockfile already resolved. CI did not see it either: the
 * shared polyglot-ci workflow then cloned sibling repos and built them from
 * SOURCE (`deps: "parser support debug"`), so the committed pins went unused
 * there. Since admin ADR-34 it clones nothing and installs what the
 * lockfile pins, so CI and every local `make test` load the same versions,
 * and this check holds both.
 *
 * WHAT IS LOADED, NOT ONLY WHAT IS DECLARED. A pin is a claim; node_modules
 * is the fact. `npm update --package-lock-only` by design does not install,
 * so the files can agree about a version this run never loaded. The two
 * install modes are told apart rather than assumed:
 *
 *   - Registry install (a real directory): its version must equal the
 *     lockfile's.
 *   - Sibling source (a symlink, OR a copy of one): a sibling linked for
 *     local work (admin's `make link`) REPLACES the published copy with a
 *     link to ../<dep>/ts, so the lockfile is not what the TS side loads and
 *     its version legitimately runs ahead of the last publish. Not compared —
 *     but the lock-vs-go.mod check still applies, because that is what CI and
 *     every unlinked run use. Such a link is never committed, and a run
 *     against one says nothing of what a consumer installs.
 *     On windows the substitution is a copy even when the log says "linked"
 *     (MSYS `ln -s` copies and exits 0), so lstat alone does not answer
 *     "is this the sibling?" — see isSiblingSource.
 *
 * Fixing a failure: `npm update --package-lock-only <pkg>` in ts/, then set
 * the same version in go/go.mod, `go mod tidy`, and `npm i`.
 */
'use strict'

const { describe, it } = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const REPO = path.join(__dirname, '..', '..')

// Only the dependencies BOTH runtimes name, as go/go.mod requires them.
// go/debugtest is not read: it is the isolated module of the debug
// integration test, and it takes the json module through a `replace` onto
// ../, so the Go toolchain already refuses it a lower parser than go/go.mod
// names.
const SHARED = [
  { npm: '@tabnas/parser', mod: 'github.com/tabnas/parser/go' },
  { npm: '@tabnas/support', mod: 'github.com/tabnas/support/go' },
]


// --- the guard ------------------------------------------------------
//
// An ordinary function over DATA — no disk, no assertions — returning the
// problems it found, so every branch can be asserted to fail when it should.
// A guard whose only expression is an it() that currently passes cannot be
// told apart from one that never fires.
//
// `installed` maps package name -> {version, fromSibling} | null.
function enginePinProblems({ lock, goMod, pkg, installed }) {
  const problems = []
  const packages = (lock && lock.packages) || {}

  for (const { npm, mod } of SHARED) {
    const entry = packages['node_modules/' + npm]
    if (null == entry) {
      problems.push(`ts/package-lock.json has no ${npm} entry`)
      continue
    }

    const m = new RegExp('^\\s*(?:require\\s+)?' +
      mod.replace(/[.\\/]/g, '\\$&') + '\\s+v(\\S+)', 'm').exec(String(goMod))
    if (null == m) {
      problems.push(`go/go.mod does not require ${mod}`)
    } else if (!entry.link && m[1] !== entry.version) {
      problems.push(
        `ts/package-lock.json pins ${npm} ${entry.version} but go/go.mod ` +
        `requires ${mod} v${m[1]}. The shared fixtures are the check that ` +
        'the two runtimes agree; run across two dependency versions they ' +
        'compare nothing.')
    }

    const got = installed && installed[npm]
    if (null != got && !got.fromSibling && !entry.link && got.version !== entry.version) {
      problems.push(
        `node_modules/${npm} is ${got.version} but ts/package-lock.json ` +
        `pins ${entry.version}. The pins can agree with each other and still ` +
        'be a version this test run never loaded — run `npm i` in ts/.')
    }
  }

  // The @tabnas/debug entry was `link: true, resolved: ../../debug/ts`. That
  // is what `npm i` writes when a sibling checkout happens to be present on
  // the author's disk, and committing it makes the lockfile unreproducible
  // everywhere else. Not specific to SHARED, so checked across the file.
  for (const [name, e] of Object.entries(packages)) {
    if ('' !== name && e && e.link) {
      problems.push(
        `ts/package-lock.json resolves ${name} to a local link ` +
        `(${e.resolved}) — a committed lockfile that points outside the repo ` +
        'installs only on the machine it was written on')
    }
  }

  // package.json and package-lock.json disagreeing is not a skew, it is a
  // broken lockfile: `npm ci` refuses to install at all. Read package.json
  // ITSELF, never the lockfile's copy of it — the broken lockfile this was
  // written for was missing @tabnas/support from both, so a check reading
  // the lockfile's own idea of package.json agreed with itself and passed.
  const declared = Object.keys((pkg && pkg.devDependencies) || {})
    .concat(Object.keys((pkg && pkg.dependencies) || {}))
  const missing = declared.filter((d) => null == packages['node_modules/' + d])
  if (0 < missing.length) {
    problems.push(
      `declared in ts/package.json but absent from ts/package-lock.json, so ` +
      `\`npm ci\` fails outright: ${missing.join(', ')}. Run \`npm i\` in ts/.`)
  }

  return problems
}


// --- reading the real repository ------------------------------------

// A symlink is not the only way a sibling gets into node_modules, and on
// windows it is not even the usual one. link_siblings, the linking step CI
// ran until admin ADR-34, ran `ln -s` and, when that exited 0 leaving a
// readable package.json, logged "linked" — but under MSYS `ln -s` COPIES the
// tree rather than linking it and still exits 0. So the windows log read
// "linked @tabnas/support -> support/ts" while what
// landed on disk was an ordinary directory. (The explicit `cp -R` fallback
// beside it reached the same place; neither left a symlink.)
//
// That directory carries the SIBLING's version, which lstat cannot tell from
// a registry install — so on windows the exemption never applied and every
// sibling was compared against the lockfile. It passed only while the two
// happened to agree, and failed the moment one moved: @tabnas/support 0.3.4
// read as "registry install" against a lockfile pinning 0.3.3, over a tree
// that was exactly what CI meant to build against. Not flakiness; a signal
// that is simply absent on one platform.
//
// The symlink was only ever standing in for the real question — is what is
// installed the sibling checkout? — so ask that instead. Pure, so both
// branches can be asserted rather than assumed.
function isSiblingSource({ linked, version, siblingVersion }) {
  if (linked) return true
  // A copy counts only if there IS a sibling beside this repo and what is
  // installed is that version. A registry install on a machine with no
  // sibling checkout has nothing to match, and one that differs from the
  // sibling is still a registry install.
  return null != siblingVersion && null != version && siblingVersion === version
}

// The sibling sits beside this repo at ../<dep>/ts — the layout
// link_siblings used ($ROOT/$dep/ts), and the one admin's `make link` uses.
function siblingVersionOf(name) {
  const dep = name.replace(/^@[^/]+\//, '')
  try {
    return JSON.parse(fs.readFileSync(
      path.join(REPO, '..', dep, 'ts', 'package.json'), 'utf8')).version
  } catch {
    return null
  }
}

function readInstalled(name) {
  const dir = path.join(REPO, 'ts', 'node_modules', name)
  let st
  try {
    // lstat, not stat: a symlink here is conclusive sibling source. Its
    // ABSENCE is not conclusive, which is what isSiblingSource settles.
    st = fs.lstatSync(dir)
  } catch {
    return null
  }
  let version = null
  try {
    version = JSON.parse(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version
  } catch { /* present but unreadable; reported as a mismatch below */ }
  return {
    version,
    fromSibling: isSiblingSource({
      linked: st.isSymbolicLink(),
      version,
      siblingVersion: siblingVersionOf(name),
    }),
  }
}

const read = (...p) => fs.readFileSync(path.join(REPO, ...p), 'utf8')
const REAL = {
  lock: JSON.parse(read('ts', 'package-lock.json')),
  goMod: read('go', 'go.mod'),
  pkg: JSON.parse(read('ts', 'package.json')),
  installed: Object.fromEntries(
    SHARED.map(({ npm }) => [npm, readInstalled(npm)])),
}


// --- fixtures -------------------------------------------------------

const PKG = { devDependencies: { '@tabnas/parser': '*', '@tabnas/support': '*' } }
const lockOf = (parser, support, extra) => ({
  packages: {
    '': {},
    'node_modules/@tabnas/parser': { version: parser },
    'node_modules/@tabnas/support': { version: support },
    ...extra,
  },
})
const goModOf = (parser, support) =>
  `require github.com/tabnas/parser/go v${parser}\n` +
  `require github.com/tabnas/support/go v${support}\n`
const base = (over) => ({
  lock: lockOf('0.8.10', '0.3.2'),
  goMod: goModOf('0.8.10', '0.3.2'),
  pkg: PKG,
  installed: null,
  ...over,
})


describe('engine pin', () => {

  it('this repository pins one version of each shared dependency', () => {
    const mode = SHARED.map(({ npm }) => {
      const g = REAL.installed[npm]
      return `${npm}: ` + (null == g ? 'not installed'
        : g.fromSibling ? `sibling source (${g.version})`
          : `registry install (${g.version})`)
    }).join(', ')
    assert.deepEqual(
      enginePinProblems(REAL), [], `engine pin problems (${mode})`)
  })

  describe('fails when it should', () => {

    it('lockfile and go.mod name different versions', () => {
      const p = enginePinProblems(base({ goMod: goModOf('0.2.0', '0.3.2') }))
      assert.equal(p.length, 1)
      assert.match(p[0], /pins @tabnas\/parser 0\.8\.10 but .*v0\.2\.0/)
    })

    it('the lockfile has no entry for a shared dependency', () => {
      const lock = lockOf('0.8.10', '0.3.2')
      delete lock.packages['node_modules/@tabnas/support']
      const p = enginePinProblems(base({ lock }))
      assert.deepEqual(p, [
        'ts/package-lock.json has no @tabnas/support entry',
        'declared in ts/package.json but absent from ts/package-lock.json, ' +
        'so `npm ci` fails outright: @tabnas/support. Run `npm i` in ts/.',
      ])
    })

    it('a lockfile entry is a local link', () => {
      const p = enginePinProblems(base({
        lock: lockOf('0.8.10', '0.3.2', {
          'node_modules/@tabnas/debug': { link: true, resolved: '../../debug/ts' },
        }),
      }))
      assert.equal(p.length, 1)
      assert.match(p[0], /@tabnas\/debug to a local link \(\.\.\/\.\.\/debug\/ts\)/)
    })

    it('go.mod does not require a shared dependency', () => {
      const p = enginePinProblems(base({ goMod: 'module x\n' }))
      assert.deepEqual(p, [
        'go/go.mod does not require github.com/tabnas/parser/go',
        'go/go.mod does not require github.com/tabnas/support/go',
      ])
    })

    it('node_modules is stale against a lockfile-only update', () => {
      const p = enginePinProblems(base({
        installed: { '@tabnas/parser': { version: '0.2.0', fromSibling: false } },
      }))
      assert.equal(p.length, 1)
      assert.match(p[0], /node_modules\/@tabnas\/parser is 0\.2\.0 but/)
    })
  })

  // How the sibling got there is the platform's choice, not a difference the
  // guard should see. This is the branch that made CI red on windows only:
  // the copy fallback is sibling source with no symlink to prove it.
  describe('sibling source is recognised however it was substituted', () => {

    it('a symlink is sibling source', () => {
      assert.equal(isSiblingSource(
        { linked: true, version: '0.9.0', siblingVersion: null }), true)
    })

    it('a copy matching the sibling checkout is sibling source', () => {
      assert.equal(isSiblingSource(
        { linked: false, version: '0.9.0', siblingVersion: '0.9.0' }), true)
    })

    it('a registry install with no sibling checkout is not', () => {
      assert.equal(isSiblingSource(
        { linked: false, version: '0.8.10', siblingVersion: null }), false)
    })

    it('a registry install beside a different sibling is not', () => {
      assert.equal(isSiblingSource(
        { linked: false, version: '0.8.10', siblingVersion: '0.9.0' }), false)
    })
  })

  // A guard that fires when it SHOULDN'T is just as broken, and this is the
  // case a run against siblings linked for local work produces.
  it('a sibling-source symlink ahead of the lockfile is not a problem', () => {
    assert.deepEqual(
      enginePinProblems(base({
        installed: {
          '@tabnas/parser': { version: '0.9.0-dev', fromSibling: true },
          '@tabnas/support': { version: '0.4.0-dev', fromSibling: true },
        },
      })),
      [],
    )
  })
})
