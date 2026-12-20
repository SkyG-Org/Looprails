package sitetest

import (
	"encoding/json"
	"html"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/SkyG-Org/Looprail/looprail/internal/front/render/browsertest"
	"github.com/SkyG-Org/Looprail/looprail/internal/telemetry"
)

// siteScript is the text of site/static/site.js.
func siteScript(t *testing.T) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(Root(t), "site", "static", "site.js"))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// The script the pages share sends to the site's own website, from its
// host, to the collector's path, and the events it may send are the ones
// telemetry.SiteEvents lists for the Telemetry page, with the same values.
func TestThePagesSendTheEventsTheTelemetryPageLists(t *testing.T) {
	t.Parallel()
	script := siteScript(t)
	for _, want := range []string{
		`website = "` + telemetry.SiteWebsite + `"`,
		`host = "` + telemetry.SiteHostname + `"`,
		`fetch("` + telemetry.SitePath + `", {`,
	} {
		if !strings.Contains(script, want) {
			t.Errorf("site.js lacks %s", want)
		}
	}
	if telemetry.SiteWebsite == telemetry.Website {
		t.Error("the pages report to the binaries' website")
	}
	m := regexp.MustCompile(`(?s)\n        events = (\{.*?\n        \}),\n`).FindStringSubmatch(script)
	if m == nil {
		t.Fatal("site.js holds no events = { ... }")
	}
	var events map[string]map[string][]string
	if err := json.Unmarshal([]byte(m[1]), &events); err != nil {
		t.Fatalf("site.js's events are not JSON: %v\n%s", err, m[1])
	}
	want := map[string]map[string][]string{}
	for _, e := range telemetry.SiteEvents() {
		if e.Name == "" {
			continue
		}
		want[e.Name] = map[string][]string{}
		if e.Key != "" {
			want[e.Name][e.Key] = e.Values
		}
	}
	if got, _ := json.Marshal(events); string(got) != mustJSON(t, want) {
		t.Errorf("site.js sends %s, the Telemetry page lists %s", got, mustJSON(t, want))
	}
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// collector stands in for the collector at /t/site: it keeps the body of
// every post, notes a request that is not a JSON POST without cookies, and
// answers as answer says: 200, 404, 500, or hang, which holds the request
// half a second and drops the connection.
type collector struct {
	answer string
	mu     sync.Mutex
	bodies []string
	bad    []string
}

func (c *collector) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	c.mu.Lock()
	c.bodies = append(c.bodies, string(body))
	if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json" || r.Header.Get("Cookie") != "" || r.URL.RawQuery != "" {
		c.bad = append(c.bad, r.Method+" "+r.URL.String()+" "+r.Header.Get("Content-Type")+" cookie "+r.Header.Get("Cookie"))
	}
	c.mu.Unlock()
	switch c.answer {
	case "200":
		w.WriteHeader(http.StatusOK)
	case "500":
		http.Error(w, "broken", http.StatusInternalServerError)
	case "hang":
		time.Sleep(500 * time.Millisecond)
		if conn, _, err := http.NewResponseController(w).Hijack(); err == nil {
			conn.Close()
		}
	default:
		http.NotFound(w, r)
	}
}

func (c *collector) got() ([]string, []string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return slices.Clone(c.bodies), slices.Clone(c.bad)
}

// asSite is base with the site's host, which the test browser resolves to
// this machine.
func asSite(base string) string {
	return strings.Replace(base, "127.0.0.1", browsertest.SiteHost, 1)
}

// sent is what a page posts for event, with data, on the page at path with
// title, when the visitor came from referrer: every field, as
// testdata/visit.js sets the visitor's.
func sent(path, title, referrer, event string, data map[string]string) map[string]any {
	payload := map[string]any{
		"website":  telemetry.SiteWebsite,
		"hostname": telemetry.SiteHostname,
		"url":      path,
		"referrer": referrer,
		"title":    title,
		"language": "en-GB",
		"screen":   "1440x960",
	}
	if event != "" {
		payload["name"] = event
	}
	if data != nil {
		payload["data"] = data
	}
	return map[string]any{"type": "event", "payload": payload}
}

// canonical gives each body as one line of sorted JSON, sorted.
func canonical(t *testing.T, bodies []string) []string {
	t.Helper()
	out := make([]string, len(bodies))
	for i, b := range bodies {
		var v any
		if err := json.Unmarshal([]byte(b), &v); err != nil {
			t.Fatalf("a post is not JSON: %v: %s", err, b)
		}
		out[i] = mustJSON(t, v)
	}
	slices.Sort(out)
	return out
}

var titleTag = regexp.MustCompile(`<title>([^<]*)</title>`)

// Served as looprails.io, each page posts its view, and the click on the
// header's GitHub link, and Home what testdata/visit.js does there: each
// event once for its action, with only its listed values, its url the path
// and the utm_ parameters alone, its referrer an origin or nothing. A
// collector that answers 200, 404 or 500, or hangs and drops the
// connection, changes nothing the page shows, throws or logs.
func TestThePagesReportToTheCollector(t *testing.T) {
	browsertest.Chromium(t)
	t.Parallel()
	out := Build(t, testVersion)
	head := guarded(t, map[string][]string{"index.html": {"visit.js"}, "docs/index.html": {"visit.js"}, "cheatsheet/index.html": {"visit.js"}, "guide/index.html": {"visit.js"}})
	for _, c := range []struct {
		name, page, answer, from, referrer string
	}{
		{"home-404", "index.html", "404", "https://news.example/a/b?c=d#e", "https://news.example"},
		{"home-hang", "index.html", "hang", "", ""},
		{"docs-200", "docs/index.html", "200", "same", ""},
		{"cheatsheet-500", "cheatsheet/index.html", "500", "https://news.example/", "https://news.example"},
		{"guide-hang", "guide/index.html", "hang", "", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			col := &collector{answer: c.answer}
			site := asSite(serveSiteTo(t, out, head, col))
			path := "/" + strings.TrimSuffix(c.page, "index.html")
			from := c.from
			if from == "same" {
				from = site + "cheatsheet/?utm_source=self"
			}
			query := url.Values{"from": {from}}.Encode()
			if from == "" {
				query = "x=1"
			}
			browsertest.Browse(t, 15*time.Second, "1280,900", site+strings.TrimPrefix(path, "/")+"?utm_source=news&"+query+"&id=7&utm_campaign=launch#nowhere")

			m := titleTag.FindStringSubmatch(Page(t, out, c.page))
			if m == nil {
				t.Fatalf("%s has no title", c.page)
			}
			title, at := html.UnescapeString(m[1]), path+"?utm_source=news&utm_campaign=launch"
			want := []map[string]any{
				sent(at, title, c.referrer, "", nil),
				sent(at, title, c.referrer, "outbound", map[string]string{"to": "github"}),
			}
			if c.page == "index.html" {
				want = append(want, sent(at, title, c.referrer, "install_copy", nil))
				for _, file := range []string{"linux-amd64", "linux-arm64", "darwin-arm64", "checksums", "releases"} {
					want = append(want, sent(at, title, c.referrer, "download", map[string]string{"file": file}))
				}
				for _, ev := range [][3]string{{"hero", "to", "start"}, {"hero", "to", "read"}, {"demo", "action", "pause"}, {"demo", "action", "kill"}, {"depth", "section", "read"}} {
					want = append(want, sent(at, title, c.referrer, ev[0], map[string]string{ev[1]: ev[2]}))
				}
			}
			wantBodies := make([]string, len(want))
			for i, w := range want {
				wantBodies[i] = mustJSON(t, w)
			}
			bodies, bad := col.got()
			if len(bad) > 0 {
				t.Errorf("requests not a JSON POST without cookies: %q", bad)
			}
			if got, want := canonical(t, bodies), canonical(t, wantBodies); !slices.Equal(got, want) {
				t.Errorf("the page posted\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
			}
		})
	}
}

// Home posts nothing, whatever the visitor does, under Do Not Track, with
// Global Privacy Control on, when a browser automation drives it, on any
// host but looprails.io and opened from disk.
func TestThePagesSendNothingWhenTheyMayNot(t *testing.T) {
	browsertest.Chromium(t)
	t.Parallel()
	out := Build(t, testVersion)
	head := guarded(t, map[string][]string{"index.html": {"visit.js"}})
	disk := t.TempDir()
	page := strings.Replace(Page(t, out, "index.html"), "<head>", "<head>"+head("index.html"), 1)
	if err := os.WriteFile(filepath.Join(disk, "index.html"), []byte(page), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name, query string
		site        bool
	}{
		{"do-not-track", "?quiet&dnt", true},
		{"global-privacy-control", "?quiet&gpc", true},
		{"webdriver", "?quiet&webdriver", true},
		{"another-host", "?quiet", false},
		{"from-disk", "", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			col := &collector{answer: "200"}
			base := serveSiteTo(t, out, head, col)
			if c.site {
				base = asSite(base)
			}
			at := base + c.query
			if c.name == "from-disk" {
				at = (&url.URL{Scheme: "file", Path: filepath.ToSlash(filepath.Join(disk, "index.html")), RawQuery: "quiet"}).String()
			}
			browsertest.Browse(t, 15*time.Second, "1280,900", at)
			if bodies, _ := col.got(); len(bodies) > 0 {
				t.Errorf("Home posted %q", bodies)
			}
		})
	}
}
