// Isolated module for the json + @tabnas/debug integration test.
// It is a SEPARATE module (its own go.mod), so the main module's
// `go test ./...` does not descend into it and stays self-contained —
// it has no dependency on the external debug tool. json's own CI runs
// it: the shared polyglot-ci `go` job builds and tests every module
// under go/, this one included. debug and parser come from the module
// proxy, at the versions required below; the json module is this
// repository's own, through the replace onto ../.
module github.com/tabnas/json/go/debugtest

go 1.24.7

require (
	github.com/tabnas/debug/go v0.3.13
	github.com/tabnas/json/go v0.5.21
)

require github.com/tabnas/parser/go v0.12.22

replace github.com/tabnas/json/go => ../
