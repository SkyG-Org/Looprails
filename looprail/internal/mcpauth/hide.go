package mcpauth

import (
	"errors"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/modelcontextprotocol/go-sdk/oauthex"
	"golang.org/x/oauth2"

	"github.com/SkyG-Org/Looprail/looprail/internal/redact"
)

// maxSaid is the most of a failure the form and the events show.
const maxSaid = 300

// errorCodes are the error codes of RFC 6749 an authorization server
// answers with, which a failure names. It names no other text the server
// sent, which may hold anything.
var errorCodes = []string{
	"invalid_request", "invalid_client", "invalid_grant", "unauthorized_client", "unsupported_grant_type",
	"invalid_scope", "access_denied", "unsupported_response_type", "server_error", "temporarily_unavailable",
}

// registrationCodes are the error codes of RFC 7591 a registration
// endpoint answers with, which a failure names.
var registrationCodes = []string{
	"invalid_redirect_uri", "invalid_client_metadata", "invalid_software_statement", "unapproved_software_statement",
}

// unread are the texts the go-sdk names a client registration that failed
// with, each followed by what the registration endpoint answered, body and
// all, which may hold the client's secret. statusText is the one of them
// followed by the answer's status first, and errorText the one the go-sdk
// names an unreadable refusal with, whose status is refusedStatus.
var unread = []string{"failed to decode successful registration response", errorText, statusText}

const (
	errorText  = "failed to decode registration error response"
	statusText = "registration failed with status"
)

// registerText is the text the go-sdk names any failed client
// registration with. Followed by one of urlFields, the registration
// endpoint's answer was read, but it quotes a URL of that answer the go-sdk
// refused, up to the field's ": ".
const registerText = "failed to register client: "

var urlFields = []string{"redirect_uris[", "client_uri: ", "logo_uri: ", "tos_uri: ", "policy_uri: ", "jwks_uri: "}

// say is err as the form, the events and the logs may show it: what a
// token or registration endpoint answered cut to its status and error
// code, e's secrets hidden, text that looks like a secret too, and no
// longer than maxSaid.
func (s *Session) say(e *entry, err error) string {
	msg := err.Error()
	var re *oauth2.RetrieveError
	if errors.As(err, &re) {
		msg = strings.Replace(msg, re.Error(), answered(re), 1)
	}
	// refused keeps only the status and the error code of a refusal the
	// go-sdk read. unreadable is not asked of its text, which it would
	// take for a status whose answer went unread.
	var ce *oauthex.ClientRegistrationError
	if errors.As(err, &ce) {
		msg = strings.Replace(msg, ce.Error(), refused(ce), 1)
	} else {
		msg = unreadable(msg)
	}
	msg = redact.Text(msg, s.hiding(e).Replace)
	if len(msg) <= maxSaid {
		return msg
	}
	cut := maxSaid
	for cut > 0 && !utf8.RuneStart(msg[cut]) {
		cut--
	}
	return msg[:cut] + "…"
}

// answered is what a token endpoint answered, as a failure names it.
func answered(re *oauth2.RetrieveError) string {
	msg := "the token endpoint answered"
	if re.Response != nil {
		msg += " " + re.Response.Status
	}
	if slices.Contains(errorCodes, re.ErrorCode) {
		msg += " " + re.ErrorCode
	}
	return msg
}

// refused is what a registration endpoint that refused the client
// answered, as a failure names it: its status, which the go-sdk reads a
// refusal of alone, and its error code. Like answered, it names no other
// text the server sent, its error_description too, which may hold anything.
func refused(ce *oauthex.ClientRegistrationError) string {
	msg := statusText + " " + refusedStatus
	if slices.Contains(registrationCodes, ce.ErrorCode) {
		msg += ": " + ce.ErrorCode
	}
	return msg
}

// refusedStatus is the status of the registration answers the go-sdk reads
// as a refusal, or fails to: no other status.
var refusedStatus = strconv.Itoa(http.StatusBadRequest) + " " + http.StatusText(http.StatusBadRequest)

// unreadable is msg with what a registration endpoint answered, which the
// go-sdk could not read, cut to its status, or to the name of the field
// whose URL it refused.
func unreadable(msg string) string {
	if i := strings.Index(msg, registerText); i >= 0 {
		head, rest := msg[:i+len(registerText)], msg[i+len(registerText):]
		for _, field := range urlFields {
			if !strings.HasPrefix(rest, field) {
				continue
			}
			if j := strings.Index(rest, ": "); j >= 0 {
				return head + rest[:j] + ": the registration endpoint's answer could not be read"
			}
		}
	}
	for _, text := range unread {
		i := strings.Index(msg, text)
		if i < 0 {
			continue
		}
		head, rest := msg[:i+len(text)], msg[i+len(text):]
		if text == errorText {
			head += " with status " + refusedStatus
		}
		if text == statusText {
			// The status is the code and a text the server chose, so it is
			// told by its code alone.
			code := strings.TrimPrefix(rest, " ")
			code = code[:min(3, len(code))]
			if n, err := strconv.Atoi(code); err == nil && n >= 100 && n <= 599 {
				head += " " + strings.TrimSpace(code+" "+http.StatusText(n))
			}
		}
		return head + ": the registration endpoint's answer could not be read"
	}
	return msg
}

// hiddenError is an error whose text say made.
type hiddenError struct {
	msg string
	err error
}

func (h *hiddenError) Error() string { return h.msg }
func (h *hiddenError) Unwrap() error { return h.err }

// hidden is err with the text say makes of it.
func (s *Session) hidden(e *entry, err error) error {
	return &hiddenError{msg: s.say(e, err), err: err}
}

// hiding hides e's secrets: the values of the variables its server takes,
// as [env.NAME], and its client's secret and the tokens it held, as
// Secrets labels them, each in every form redact.Exact hides.
func (s *Session) hiding(e *entry) *strings.Replacer {
	r, _ := redact.Exact(e.server.Secrets, s.Secrets(e.names[0]))
	return r
}
