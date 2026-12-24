// Command goserver serves the Blood tests of internal/httpclient with Go's
// net/http: one plain HTTP server and one TLS server per certificate case,
// each on its own loopback port. It makes a test CA, a second CA and their
// certificates at start, prints one JSON line with the ports and the test
// CA's PEM, and serves until its standard input closes.
//
// Run from blood/: go run internal/httpclient/testdata/goserver.go
package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

type authority struct {
	cert *x509.Certificate
	key  *ecdsa.PrivateKey
	pem  []byte
}

var serial int64

func template(name string, notBefore, notAfter time.Time) *x509.Certificate {
	serial++
	return &x509.Certificate{
		SerialNumber: big.NewInt(serial),
		Subject:      pkix.Name{CommonName: name},
		NotBefore:    notBefore,
		NotAfter:     notAfter,
	}
}

func newAuthority(name string) authority {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	check(err)
	t := template(name, time.Now().Add(-time.Hour), time.Now().Add(24*time.Hour))
	t.IsCA = true
	t.BasicConstraintsValid = true
	t.KeyUsage = x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature
	der, err := x509.CreateCertificate(rand.Reader, t, t, &key.PublicKey, key)
	check(err)
	cert, err := x509.ParseCertificate(der)
	check(err)
	return authority{cert, key, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})}
}

// leaf is a server certificate for hosts, signed by ca, or by itself when ca
// is nil.
func leaf(ca *authority, hosts []string, notBefore, notAfter time.Time) tls.Certificate {
	return leafFor(ca, hosts, notBefore, notAfter, x509.ExtKeyUsageServerAuth)
}

// leafFor is leaf with the one extended key usage given.
func leafFor(ca *authority, hosts []string, notBefore, notAfter time.Time, usage x509.ExtKeyUsage) tls.Certificate {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	check(err)
	t := template(hosts[0], notBefore, notAfter)
	t.KeyUsage = x509.KeyUsageDigitalSignature
	t.ExtKeyUsage = []x509.ExtKeyUsage{usage}
	for _, h := range hosts {
		if ip := net.ParseIP(h); ip != nil {
			t.IPAddresses = append(t.IPAddresses, ip)
		} else {
			t.DNSNames = append(t.DNSNames, h)
		}
	}
	parent, signer := t, key
	if ca != nil {
		parent, signer = ca.cert, ca.key
	}
	der, err := x509.CreateCertificate(rand.Reader, t, parent, &key.PublicKey, signer)
	check(err)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}
}

// underLeaf is a server certificate for hosts signed by the key of a leaf
// of ca, which is no CA, sent with that leaf as its intermediate.
func underLeaf(ca *authority, hosts []string, now time.Time) tls.Certificate {
	mid := leaf(ca, []string{"intermediate.example"}, now.Add(-time.Hour), now.Add(24*time.Hour))
	midCert, err := x509.ParseCertificate(mid.Certificate[0])
	check(err)
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	check(err)
	t := template(hosts[0], now.Add(-time.Hour), now.Add(24*time.Hour))
	t.KeyUsage = x509.KeyUsageDigitalSignature
	t.ExtKeyUsage = []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}
	t.DNSNames = hosts
	der, err := x509.CreateCertificate(rand.Reader, t, midCert, &key.PublicKey, mid.PrivateKey)
	check(err)
	return tls.Certificate{Certificate: [][]byte{der, mid.Certificate[0]}, PrivateKey: key}
}

// echo answers with the request as JSON: its method, path, query, headers
// with sorted names, and body.
func echo(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	names := make([]string, 0, len(r.Header))
	for k := range r.Header {
		names = append(names, k)
	}
	sort.Strings(names)
	headers := make([]string, 0, len(names))
	for _, k := range names {
		headers = append(headers, k+": "+strings.Join(r.Header[k], ","))
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Seen", r.Method)
	json.NewEncoder(w).Encode(map[string]any{
		"method": r.Method, "path": r.URL.Path, "query": r.URL.RawQuery,
		"headers": headers, "body": string(body), "host": r.Host,
	})
}

func mux() *http.ServeMux {
	m := http.NewServeMux()
	m.HandleFunc("/echo", echo)
	m.HandleFunc("/redirect", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/echo?from=redirect", http.StatusFound)
	})
	// /away sends the client off the machine over plain HTTP, to an
	// address of TEST-NET-1 that no host answers.
	m.HandleFunc("/away", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://192.0.2.1/echo", http.StatusFound)
	})
	m.HandleFunc("/status/{code}", func(w http.ResponseWriter, r *http.Request) {
		code, _ := strconv.Atoi(r.PathValue("code"))
		w.WriteHeader(code)
		fmt.Fprintf(w, "status %d", code)
	})
	// /chunks/{n} writes n numbered lines, flushing after each, so the
	// response goes out chunked.
	m.HandleFunc("/chunks/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, _ := strconv.Atoi(r.PathValue("n"))
		for i := 0; i < n; i++ {
			fmt.Fprintf(w, "line %d\n", i)
			w.(http.Flusher).Flush()
		}
	})
	m.HandleFunc("/big/{n}", func(w http.ResponseWriter, r *http.Request) {
		n, _ := strconv.Atoi(r.PathValue("n"))
		w.Header().Set("Content-Length", strconv.Itoa(n))
		w.Write([]byte(strings.Repeat("x", n)))
	})
	// /hang sends its head and one line, then holds the response open until
	// the client goes away.
	m.HandleFunc("/hang", func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, "started\n")
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	})
	// /events is a Server-Sent Events stream of three events.
	m.HandleFunc("/events", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		for i := 0; i < 3; i++ {
			fmt.Fprintf(w, "id: %d\nevent: tick\ndata: n=%d\n\n", i, i)
			w.(http.Flusher).Flush()
		}
	})
	return m
}

func listen() net.Listener {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	check(err)
	return l
}

func port(l net.Listener) int { return l.Addr().(*net.TCPAddr).Port }

func serveTLS(cert tls.Certificate, maxVersion uint16) int {
	l := listen()
	cfg := &tls.Config{Certificates: []tls.Certificate{cert}, MaxVersion: maxVersion}
	// The refused handshakes are the point of the bad cases: keep their
	// logs out of the test's output.
	srv := &http.Server{Handler: mux(), TLSConfig: cfg, ErrorLog: log.New(io.Discard, "", 0)}
	go srv.Serve(tls.NewListener(l, cfg))
	return port(l)
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func main() {
	ca := newAuthority("looprail test CA")
	other := newAuthority("looprail other CA")
	now := time.Now()
	hosts := []string{"localhost", "127.0.0.1"}
	valid := leaf(&ca, hosts, now.Add(-time.Hour), now.Add(24*time.Hour))
	plain := listen()
	go http.Serve(plain, mux())
	ports := map[string]any{
		"http":        port(plain),
		"valid":       serveTLS(valid, 0),
		"expired":     serveTLS(leaf(&ca, hosts, now.Add(-48*time.Hour), now.Add(-24*time.Hour)), 0),
		"wrong_host":  serveTLS(leaf(&ca, []string{"other.example"}, now.Add(-time.Hour), now.Add(24*time.Hour)), 0),
		"self_signed": serveTLS(leaf(nil, hosts, now.Add(-time.Hour), now.Add(24*time.Hour)), 0),
		"wrong_ca":    serveTLS(leaf(&other, hosts, now.Add(-time.Hour), now.Add(24*time.Hour)), 0),
		"tls12":       serveTLS(valid, tls.VersionTLS12),
		"not_yet":     serveTLS(leaf(&ca, hosts, now.Add(24*time.Hour), now.Add(48*time.Hour)), 0),
		"client_only": serveTLS(leafFor(&ca, hosts, now.Add(-time.Hour), now.Add(24*time.Hour), x509.ExtKeyUsageClientAuth), 0),
		"under_leaf":  serveTLS(underLeaf(&ca, hosts, now), 0),
		"ca":          string(ca.pem),
	}
	line, err := json.Marshal(ports)
	check(err)
	os.Stdout.Write(append(line, '\n'))
	io.Copy(io.Discard, os.Stdin)
}
