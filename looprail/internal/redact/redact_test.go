package redact

import (
	"slices"
	"strings"
	"testing"

	"github.com/SkyG-Org/Looprail/looprail/internal/redact/redacttest"
)

func TestTextHidesEverySecret(t *testing.T) {
	exact := strings.NewReplacer(redacttest.SecretValue, "[env."+redacttest.SecretName+"]").Replace
	got := Text(redacttest.Fixture, exact)
	for _, v := range redacttest.Values {
		if strings.Contains(got, v) {
			t.Errorf("%q is still in:\n%s", v, got)
		}
	}
	for _, want := range []string{"RUN_SECRET=[env.RUN_SECRET]", "db_password = \"[redacted]\"", "API_TOKEN: [redacted]", "config:"} {
		if !strings.Contains(got, want) {
			t.Errorf("want %q in:\n%s", want, got)
		}
	}
}

func TestLooksHidesAnAssignmentAfterAPath(t *testing.T) {
	got := Looks(`src/secrets.txt:10:db_password = "hunter2hunter2"`)
	if want := `src/secrets.txt:10:db_password = "[redacted]"`; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestLooksKeepsCode(t *testing.T) {
	for _, s := range []string{
		`apiKey := os.Getenv("API_KEY")`,
		`if token == expected {`,
		`key: value`,
		`TOKEN=${GITHUB_TOKEN}`,
		`secret = [env.SECRET]`,
		`keyboard layout`,
		`token = next(tokens)`,
	} {
		if got := Looks(s); got != s {
			t.Errorf("Looks(%q) = %q, want it unchanged", s, got)
		}
	}
}

func TestFormsHoldEachQuotingAndEscape(t *testing.T) {
	for v, want := range map[string][]string{
		`Pa ss<w>"rd=1;é`: {
			`Pa ss<w>"rd=1;é`,
			`Pa ss<w>\"rd=1;é`,
			`Pa ss<w>\"rd=1;é`,
			`Pa ss\\u003cw\\u003e\\\"rd=1;é`,
			`Pa ss<w>\\\"rd=1;é`,
			`Pa+ss%3Cw%3E%22rd%3D1%3B%C3%A9`,
			`Pa%20ss%3Cw%3E%22rd=1%3B%C3%A9`,
			`Pa%20ss%3Cw%3E%22rd=1;%C3%A9`,
		},
		"s3cr3t/t0ken+&x": {
			`s3cr3t/t0ken+&x`,
			`s3cr3t\/t0ken+&x`,
			`s3cr3t\/t0ken+&x`,
			`s3cr3t/t0ken+\\u0026x`,
			`s3cr3t\\/t0ken+&x`,
			`s3cr3t\\\/t0ken+&x`,
			`s3cr3t%2Ft0ken%2B%26x`,
		},
		"a\x01b": {`a\u0001b`, `a\x01b`, `a\\u0001b`, `a\\x01b`},
	} {
		got := Forms(v)
		if got[0] != v {
			t.Errorf("Forms(%q)[0] = %q, want the value", v, got[0])
		}
		for _, w := range want {
			if !slices.Contains(got, w) {
				t.Errorf("Forms(%q) = %q, want %q in it", v, got, w)
			}
		}
	}
	if got := Forms("s3cr3t-t0k3n_1.x~"); !slices.Equal(got, []string{"s3cr3t-t0k3n_1.x~"}) {
		t.Errorf("a value nothing escapes has the forms %q", got)
	}
	if got := Forms(""); got != nil {
		t.Errorf("the empty value has the forms %q", got)
	}
}
