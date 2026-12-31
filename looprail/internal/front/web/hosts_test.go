package web

import (
	"net/http"
	"testing"
)

// The pages answer on a host AllowHosts names, as a reverse proxy sends
// it, and take a post from its page over http or https. Any other host is
// still misdirected, another site's post is refused, and a loopback host
// takes no https origin.
func TestThePagesAnswerOnTheHostsAProxyServesThemOn(t *testing.T) {
	const proxy = "looprail.example.com"
	a := attachTo(t, t.TempDir())
	feedQuestion(t, a)
	if err := a.w.Begin(Page{}); err != nil {
		t.Fatal(err)
	}
	if rec := get(a.w, "", proxy); rec.Code != http.StatusMisdirectedRequest {
		t.Errorf("GET on %s before AllowHosts: %d", proxy, rec.Code)
	}
	a.w.AllowHosts([]string{proxy})
	for _, host := range []string{proxy, "LoopRail.Example.COM"} {
		if rec := get(a.w, "", host); rec.Code != http.StatusOK {
			t.Errorf("GET on %s: %d %.200s", host, rec.Code, rec.Body)
		}
	}
	if rec := get(a.w, "", "other.example.com"); rec.Code != http.StatusMisdirectedRequest {
		t.Errorf("GET on another host: %d", rec.Code)
	}
	streamOn(t, a.w, proxy).find(t, "the snapshot", func(m map[string]any) bool { return m["type"] == "snapshot" })
	from := func(host, origin string) func(*http.Request) {
		return func(r *http.Request) { r.Host, r.Header["Origin"] = host, []string{origin} }
	}
	for _, c := range []struct{ host, origin string }{
		{proxy, "https://evil.example"},
		{proxy, "https://" + proxy + ":8443"},
		{"127.0.0.1:1", "https://127.0.0.1:1"},
	} {
		if p := answer(t, a.post("control", `{"action":"pause"}`, from(c.host, c.origin))); p.code != http.StatusForbidden {
			t.Errorf("a post on %s from %s: %d %v", c.host, c.origin, p.code, p.body)
		}
	}
	if a.replied() != 0 {
		t.Fatalf("a refused post reached the run")
	}
	a.post("answer", `{"id":"q1","text":"yes"}`, from(proxy, "https://"+proxy))
	if r := a.reply(t, 1); r["answer"] != "q1" || r["text"] != "yes" {
		t.Errorf("the answer through the proxy: %v", r)
	}
}
