# json

<!-- tabnas-badges -->
[![npm](https://tabnas.github.io/status/badges/json-npm.svg)](https://www.npmjs.com/package/@tabnas/json)
[![CI](https://github.com/tabnas/json/actions/workflows/ci.yml/badge.svg)](https://github.com/tabnas/json/actions/workflows/ci.yml)
[![go](https://tabnas.github.io/status/badges/json-go.svg)](https://pkg.go.dev/github.com/tabnas/json/go)
[![crates.io](https://tabnas.github.io/status/badges/json-crate.svg)](https://crates.io/crates/tabnas-json)
[![tabnas standard](https://tabnas.github.io/status/badges/json-standard.svg)](https://tabnas.github.io/status/)
<!-- /tabnas-badges -->

A standard JSON parser for TypeScript/JavaScript, Go and Rust, built as
a grammar plugin for the [`tabnas`](https://github.com/tabnas/parser)
parsing engine.

Docs, guides, the error reference and the playground: **[tabnas.dev](https://tabnas.dev)**.

```
{"a":1,"b":[2,3]}  →  { a: 1, b: [2, 3] }
```

This package implements exactly the JSON grammar defined by
[RFC 8259](https://www.rfc-editor.org/rfc/rfc8259) / ECMA-404 and nothing
more: objects, arrays, strings, numbers, and the literals `true`, `false`
and `null`. It rejects everything an extended grammar would relax:
comments, trailing commas, unquoted keys, single-quoted and multiline
strings, implicit objects and arrays, hex/octal numbers, leading zeros.
If `JSON.parse` (TS/JS) or `encoding/json` (Go) would reject the input,
so does this parser. Rust holds the same line on every case RFC 8259
makes mandatory; on the handful the RFC leaves implementation-defined it
differs from `serde_json` in eleven documented places, listed in
`rs/tests/conformance_test.rs` and summarised in
[`rs/doc/concepts.md`](rs/doc/concepts.md). The largest group is a lone
surrogate in a `\u` escape, which `serde_json` rejects and this parser
turns into U+FFFD, as `encoding/json` does.

That claim is verified against
[nst/JSONTestSuite](https://github.com/nst/JSONTestSuite), the standard
cross-implementation JSON parsing suite: **95/95 must-accept and 188/188
must-reject in all three runtimes**, every one of the 283 cases RFC 8259
makes mandatory. On the 35 implementation-defined cases, where the RFC
leaves the choice open, TypeScript and Go match their platform parser on
all 35 and Rust on 24, with the other 11 named individually in the test
that grades them. The suite is not vendored; fetch it with
`make json-test-suite`, and the conformance tests in
`ts/test/conformance.test.js`, `go/conformance_test.go` and
`rs/tests/conformance_test.rs` run as part of the normal test suite.

## How it works

The [`tabnas`](https://github.com/tabnas/parser) engine ships **no
grammar**; every grammar is a plugin. This package supplies the
standard-JSON grammar plugin for all three runtimes. The rule set
(`val` / `map` / `list` / `pair` / `elem`) is the **"Plain JSON"** grammar
from [`jsonic`](https://github.com/tabnas/jsonic), the pure-JSON core
jsonic defines before extending it for the relaxed jsonic format. Here
that core is installed on its own, with the lexer restricted to strict
JSON.

> This repository began from the
> [`tabnas/jsonic`](https://github.com/tabnas/jsonic) template and was
> refactored down to a standard JSON parser: it keeps jsonic's Plain JSON
> grammar and drops the extended grammar, in both TS and Go.

Because it is a plain grammar plugin on the shared engine, it is intended
to be the **foundation other tabnas parsers build on**: `use` it first,
then layer additional rules on the shared `val` / `map` / `list` /
`pair` / `elem` rules.

## Choose your runtime

| Runtime | Start here |
|---|---|
| **TypeScript / JavaScript** (`@tabnas/json`) | [`ts/README.md`](ts/README.md) |
| **Go** (`github.com/tabnas/json/go`) | [`go/README.md`](go/README.md) |
| **Rust** (`tabnas-json`) | [`rs/README.md`](rs/README.md) |

All three are grammar plugins on the `tabnas` engine: the TypeScript
package on the `@tabnas/parser` npm package, the Go module on
`github.com/tabnas/parser/go`, the Rust crate on the `tabnas` crate.
TypeScript is canonical, and all three suites run the shared conformance
fixtures in [`test/spec/`](test/spec/).

## Documentation

Full [Diátaxis](https://diataxis.fr) documentation, four quadrants per
runtime:

| | TypeScript / JavaScript | Go | Rust |
|---|---|---|---|
| **Tutorial** (learn) | [`ts/doc/tutorial.md`](ts/doc/tutorial.md) | [`go/doc/tutorial.md`](go/doc/tutorial.md) | [`rs/doc/tutorial.md`](rs/doc/tutorial.md) |
| **How-to** (recipes) | [`ts/doc/guide.md`](ts/doc/guide.md) | [`go/doc/guide.md`](go/doc/guide.md) | [`rs/doc/guide.md`](rs/doc/guide.md) |
| **Reference** (API/CLI) | [`ts/doc/reference.md`](ts/doc/reference.md) | [`go/doc/reference.md`](go/doc/reference.md) | [`rs/doc/reference.md`](rs/doc/reference.md) |
| **Concepts** (why) | [`ts/doc/concepts.md`](ts/doc/concepts.md) | [`go/doc/concepts.md`](go/doc/concepts.md) | [`rs/doc/concepts.md`](rs/doc/concepts.md) |

The command-line tool is a TypeScript and Go feature; the Rust port is a
library only.

## Quick example

TypeScript / JavaScript:

```ts
import { parse, json } from '@tabnas/json'

parse('{"a":1,"b":[2,3]}') // { a: 1, b: [2, 3] }

// or install the plugin on your own engine instance:
import { Tabnas } from '@tabnas/parser'
const tn = new Tabnas({ plugins: [json] })
tn.parse('[1,2,3]')
```

Go:

```go
import (
	tabnasjson "github.com/tabnas/json/go"
	tabnas "github.com/tabnas/parser/go"
)

v, err := tabnasjson.Parse(`{"a":1,"b":[2,3]}`)

// or install the plugin on your own engine instance:
j := tabnas.Make()
j.Use(tabnasjson.Json)
v, err = j.Parse(`[1,2,3]`)
```

Rust:

```rust
let value = tabnas_json::parse(r#"{"a":1,"b":[2,3]}"#)?;

// or install the plugin on your own engine instance:
let mut parser = tabnas::Tabnas::new();
tabnas_json::json(&mut parser)?;
let value = parser.parse("[1,2,3]")?;
```

## Building locally

The TypeScript and Go sides take the `tabnas` engine from the npm registry
and the Go module proxy. The Rust crate takes it by path (`rs/Cargo.toml`),
so it needs a sibling checkout of the engine:

```bash
git clone https://github.com/tabnas/parser     # sibling of this repo
git clone https://github.com/tabnas/json
```

Then run each runtime's tests; see
[`AGENTS.md`](AGENTS.md) and the per-runtime READMEs. CI does this
automatically (`.github/workflows/ci.yml`).

## Grammar diagram

The grammar as a railroad/syntax diagram, generated from the live grammar
with [`@tabnas/railroad`](https://github.com/tabnas/railroad):

![json grammar railroad diagram](ts/doc/grammar.svg)

ASCII version: [`ts/doc/grammar.txt`](ts/doc/grammar.txt).

## License

MIT.
