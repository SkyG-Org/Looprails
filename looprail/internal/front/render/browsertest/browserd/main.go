// Command browserd serves the one Chromium that `looprail-dev check web`
// gives all its test binaries, so the check launches a browser once rather
// than once per binary. It launches it with the flags browsertest gives
// its own, on Chromium's pipe, with no DevTools port. It serves the
// browser on a unix socket in a folder only this user may open, and
// writes the socket and its own process to -endpoint. It serves until it
// gets SIGTERM, SIGINT or SIGHUP, or its parent ends. Then it stops the
// browser's whole process group, writes what it saw, as browsertest.Stats,
// to -report, and prints it on one line. It exits 1 when the browser could
// not start or ended before it was asked to stop.
//
// A test binary started with browsertest.EndpointEnv set to that socket
// connects to the browser and disposes of the contexts it made as it ends.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
)

func main() {
	endpoint := flag.String("endpoint", "", "the file to write the browser's socket and browserd's process to, as JSON")
	report := flag.String("report", "", "the file to write what the browser did and used to, as JSON")
	flag.Parse()
	if *endpoint == "" || flag.NArg() > 0 {
		fmt.Fprintln(os.Stderr, "usage: browserd -endpoint FILE [-report FILE]")
		os.Exit(2)
	}
	os.Exit(serve(*endpoint, *report))
}

func serve(endpoint, report string) int {
	// The signals are caught before the browser starts, so one that comes
	// while it starts still stops it.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT, syscall.SIGHUP)
	defer stop()
	parent := os.Getppid()
	s, err := browsertest.Serve()
	if err != nil {
		fmt.Fprintf(os.Stderr, "browserd: %v\n", err)
		return 1
	}
	if err := browsertest.WriteEndpoint(endpoint, browsertest.Endpoint{Socket: s.Socket, PID: os.Getpid()}); err != nil {
		s.Close()
		fmt.Fprintf(os.Stderr, "browserd: %v\n", err)
		return 1
	}
	orphaned := make(chan struct{})
	go func() {
		for os.Getppid() == parent {
			time.Sleep(250 * time.Millisecond)
		}
		close(orphaned)
	}()
	why := ""
	select {
	case <-ctx.Done():
	case <-orphaned:
		why = "its parent ended"
	case <-s.Lost():
		why = "the browser ended"
	}
	stats := s.Close()
	line, _ := json.Marshal(stats)
	if report != "" {
		if err := os.WriteFile(report, line, 0o600); err != nil {
			fmt.Fprintf(os.Stderr, "browserd: %v\n", err)
		}
	}
	fmt.Fprintf(os.Stderr, "browserd: %s\n", line)
	if stats.Lost {
		fmt.Fprintf(os.Stderr, "browserd: %s before the suite stopped it\n", why)
		return 1
	}
	if why != "" {
		fmt.Fprintf(os.Stderr, "browserd: stopped, as %s\n", why)
	}
	return 0
}
