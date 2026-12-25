package tui

import (
	"context"
	"errors"
	"io"
	"slices"
	"strings"

	tea "github.com/charmbracelet/bubbletea"

	runmodel "github.com/SkyG-Org/Looprail/looprail/internal/front/model"
	"github.com/SkyG-Org/Looprail/looprail/internal/front/ui"
	"github.com/SkyG-Org/Looprail/looprail/internal/harnessauth"
	"github.com/SkyG-Org/Looprail/looprail/internal/mcpauth"
	"github.com/SkyG-Org/Looprail/looprail/internal/protocol/events"
	"github.com/SkyG-Org/Looprail/looprail/internal/text"
)

// SignIn shows a sign-in that no run holds, as looprail list starts one
// (LRP-0046), on a screen of its own read from in and drawn to out, under
// title. Each authorize form is drawn as a run's screen draws it, with the
// same choices, and the choice that cancels says Cancel. open makes the
// sign-in with the Asker that shows its forms; the screen ends once open
// returns, with what it returned. Esc, q or ctrl+c leave the screen at
// once, even while a server does not answer: open's context is cancelled,
// and the sign-in counts as cancelled.
func SignIn(ctx context.Context, title string, in io.Reader, out io.Writer, open func(context.Context, mcpauth.Asker) error) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	decideLook(out)
	m := &signIn{title: title, pane: newRequestsPane()}
	m.pane.cancel = "Cancel"
	p := tea.NewProgram(m, tea.WithInput(in), tea.WithOutput(out), tea.WithAltScreen())
	ask := &signInAsker{p: p, gone: make(chan struct{})}
	ended := make(chan error, 1)
	go func() {
		err := open(ctx, ask)
		ended <- err
		p.Send(signInEnded{})
	}()
	_, err := p.Run()
	close(ask.gone)
	cancel()
	opened := <-ended
	switch {
	case err != nil:
		return err
	case m.left:
		return mcpauth.ErrDeclined
	}
	return opened
}

// signInAsker shows each authorize form on the sign-in screen, and waits
// for the choice made there.
type signInAsker struct {
	p *tea.Program
	// gone is closed once the screen is.
	gone chan struct{}
}

// errScreenGone is a form asked after the screen closed.
var errScreenGone = errors.New("the sign-in screen closed")

func (a *signInAsker) Authorize(ctx context.Context, form events.Authorize) (events.AuthorizeChoice, error) {
	answers := make(chan events.AuthorizeChoice, 1)
	select {
	case <-a.gone:
		return events.AuthorizeChoice{}, errScreenGone
	default:
	}
	a.p.Send(signInForm{form: form, answers: answers})
	select {
	case c := <-answers:
		return c, nil
	case <-a.gone:
		return events.AuthorizeChoice{}, errScreenGone
	case <-ctx.Done():
		return events.AuthorizeChoice{}, ctx.Err()
	}
}

func (a *signInAsker) Authorized(string) {}

// signIn is the sign-in screen: the form that waits, drawn by a requests
// pane of its own.
type signIn struct {
	title   string
	pane    *requestsPane
	req     *runmodel.Request
	answers chan events.AuthorizeChoice
	width   int
	height  int
	// left says the person left the screen before the sign-in ended.
	left bool
}

// signInForm is a form to show, and where its choice goes.
type signInForm struct {
	form    events.Authorize
	answers chan events.AuthorizeChoice
}

// cleanAuthorize is form with no control character in any of its texts,
// as text.Clean cleans them, so a server or harness a looprail file names
// cannot repaint the terminal of the sign-in screen that looprail list
// opens. The ids, states and addresses the screen hands back stay as they
// are, and so does each harness's command, which the screen runs and draws
// cleaned; the links lose nothing, as a valid one holds no control
// character.
func cleanAuthorize(form events.Authorize) events.Authorize {
	form.File, form.Step = text.Clean(form.File), text.Clean(form.Step)
	form.Servers = slices.Clone(form.Servers)
	for i, s := range form.Servers {
		s.Name, s.URL, s.Issuer = text.Clean(s.Name), text.Clean(s.URL), text.Clean(s.Issuer)
		s.Link, s.Error = text.Clean(s.Link), text.CleanLines(s.Error)
		s.Scopes = cleanAll(s.Scopes)
		form.Servers[i] = s
	}
	form.Harnesses = slices.Clone(form.Harnesses)
	for i, h := range form.Harnesses {
		h.Name, h.Link, h.Hint = text.Clean(h.Name), text.Clean(h.Link), text.CleanLines(h.Hint)
		h.Error = text.CleanLines(h.Error)
		h.Agents, h.Terminal = cleanAll(h.Agents), cleanAll(h.Terminal)
		h.Methods = slices.Clone(h.Methods)
		for j, m := range h.Methods {
			m.Name, m.Description = text.Clean(m.Name), text.Clean(m.Description)
			h.Methods[j] = m
		}
		form.Harnesses[i] = h
	}
	return form
}

// cleanAll is each of ss cleaned as text.Clean cleans it.
func cleanAll(ss []string) []string {
	if ss == nil {
		return nil
	}
	out := make([]string, len(ss))
	for i, s := range ss {
		out[i] = text.Clean(s)
	}
	return out
}

// signInEnded is the sign-in ended.
type signInEnded struct{}

// signInPasted is what came of handing a pasted address to the redirect
// address of the form req, or a paste or an input to the intake of a form
// of harnesses; typed says it was an input.
type signInPasted struct {
	req   string
	err   error
	typed bool
}

func (m *signIn) Init() tea.Cmd { return nil }

func (m *signIn) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width, m.height = msg.Width, msg.Height
	case signInForm:
		form := cleanAuthorize(msg.form)
		m.req = &runmodel.Request{ID: form.ID, Kind: runmodel.KindAuthorize, Step: form.Step, Authorize: &form}
		m.answers = msg.answers
	case signInEnded:
		return m, tea.Quit
	case authorizeOpened:
		m.pane.opened(msg)
	case authorizeReturned:
		return m, m.pane.returned(msg)
	case signInPasted:
		what, took := "The address was not taken: ", "Looprail has the address."
		if msg.typed {
			what, took = "What you typed was not taken: ", "Looprail typed it into the sign-in."
		}
		if msg.err != nil {
			delete(m.pane.noted, msg.req)
			m.pane.said[msg.req] = what + msg.err.Error()
			break
		}
		delete(m.pane.said, msg.req)
		m.pane.noted[msg.req] = took
	case tea.KeyMsg:
		if m.leaves(msg) {
			m.left = true
			return m, tea.Quit
		}
		if m.req == nil {
			return m, nil
		}
		cmd, _ := m.pane.authorizeKey(msg, m.req, m.choose)
		return m, cmd
	}
	return m, nil
}

// leaves says k leaves the screen: ctrl+c always, and esc or q unless an
// address is being pasted, where esc goes back to the choices.
func (m *signIn) leaves(k tea.KeyMsg) bool {
	switch k.String() {
	case "ctrl+c":
		return true
	case "esc", "q":
		return m.req == nil || !m.pane.authList(m.req).typing
	}
	return false
}

// choose hands c to the form that waits, and a pasted address to the
// form's redirect address, as the browser would have; on a form of
// harnesses, a paste or an input goes to the form's intake, never to the
// form's answers.
func (m *signIn) choose(c events.AuthorizeChoice) tea.Cmd {
	if m.req == nil {
		return nil
	}
	c.Form = m.req.ID
	if harnessForm(m.req.Authorize) && c.Secret() {
		id, intake := m.req.ID, m.req.Authorize.Intake
		return func() tea.Msg {
			return signInPasted{req: id, typed: c.Action == events.AuthorizeInput, err: harnessauth.Deliver(context.Background(), intake, c)}
		}
	}
	if c.Action == events.AuthorizePaste {
		id, redirect, pasted := m.req.ID, m.req.Authorize.Redirect, c.URL
		return func() tea.Msg {
			return signInPasted{req: id, err: mcpauth.Deliver(context.Background(), redirect, pasted)}
		}
	}
	select {
	case m.answers <- c:
	default:
	}
	return nil
}

func (m *signIn) View() string {
	width := max(m.width, 60)
	if m.req == nil {
		lines := []string{emojiOf(ui.Key) + askStyle.Render(m.title) + faint.Render(" · no step runs"), "",
			faint.Render("Looking for the servers that need a sign-in…"), "", faint.Render("esc cancels")}
		return strings.Join(lines, "\n")
	}
	lines := []string{emojiOf(ui.Key) + askStyle.Render(m.title) + faint.Render(" · no step runs"+formDone(m.req.Authorize)), ""}
	body := m.pane.body(&State{Focus: "requests"}, m.req, width, max(m.height-4, 10))
	lines = append(append(lines, body...), "", faint.Render("↑/↓ choose · enter confirms · esc cancels"))
	return strings.Join(lines, "\n")
}
