// Command looprail-scriptworker runs jq filters and Starlark scripts for
// the Blood looprail, which keeps both interpreters on Go: it wraps the
// packages jq and scripting and changes nothing of what they do.
//
// It speaks JSON-RPC 2.0 on stdin and stdout, one message per line, and
// serves many requests at once, each by its id. Its first line, the hello,
// says which version of the protocol it speaks and which build it is. It
// exits once stdin ends, after it has cancelled every request still
// running. It assumes nothing of where it lives.
// docs/contributing/blood-scriptworker.md defines the protocol.
//
// It takes no argument. It writes to stderr only when it fails.
package main

import (
	"fmt"
	"os"
)

func main() {
	if len(os.Args) > 1 {
		fmt.Fprintln(os.Stderr, "looprail-scriptworker takes no argument: it serves the scriptworker protocol on stdin and stdout")
		os.Exit(2)
	}
	if err := serve(os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "looprail-scriptworker:", err)
		os.Exit(1)
	}
}
