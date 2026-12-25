// visit.js runs in the head of a page the telemetry tests serve, after
// guard.js and before any script of the page. It sets what the page reads
// of the visitor: navigator.webdriver false, unless the query has webdriver,
// navigator.doNotTrack "1" with dnt, navigator.globalPrivacyControl true
// with gpc, the language en-GB, a screen of 1440 x 960, and the referrer the
// query's from names. It notes each post to /t/site. Once the page loaded it
// clicks the header's GitHub link and, on Home, does what each event of the
// pages is sent for, and what none is sent for: it copies the install
// command and the title, clicks every release link, the hero's buttons,
// Pause and Kill twice each, a link to the guide, and a release link and a
// hero button the page does not hold, scrolls to the Read section and back,
// sending the page a scroll event each time, then leaves twice. It marks the
// body data-test="passed" when guard.js noted nothing, no cookie and no
// storage key but the release's is set, every post was a keepalive fetch
// with no credentials, and, with quiet in the query, nothing was posted.
(function () {
    'use strict';
    var query = new URLSearchParams(location.search),
        posts = [],
        own = window.fetch;
    function set(obj, key, value) {
        Object.defineProperty(obj, key, { configurable: true, get: function () { return value; } });
    }
    set(navigator, 'webdriver', query.has('webdriver'));
    set(navigator, 'doNotTrack', query.has('dnt') ? '1' : null);
    set(navigator, 'globalPrivacyControl', query.has('gpc'));
    set(navigator, 'language', 'en-GB');
    set(screen, 'width', 1440);
    set(screen, 'height', 960);
    if (query.has('from')) set(document, 'referrer', query.get('from'));
    window.fetch = function (input, init) {
        var url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.pathname === '/t/site') posts.push(init || {});
        return own.apply(window, arguments);
    };

    function must(ok, message) {
        if (!ok) throw new Error(message);
    }
    function sleep(ms) {
        return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }
    function click(el) {
        must(el, 'nothing to click');
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
    function copy(el) {
        var range = document.createRange(), selection = window.getSelection();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
        el.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true }));
        selection.removeAllRanges();
    }
    // extra adds a link the page does not hold into parent.
    function extra(parent, href) {
        var a = document.createElement('a');
        a.href = href;
        a.textContent = 'extra';
        parent.appendChild(a);
        return a;
    }

    async function drive() {
        var $ = function (sel) { return document.querySelector(sel); },
            $$ = function (sel) { return [].slice.call(document.querySelectorAll(sel)); },
            downloads = 'https://github.com/SkyG-Org/Looprails/releases/latest/download/';
        copy($('#install-cmd'));
        copy($('#hero-title'));
        $$('#install a').forEach(function (a) {
            if (a.href.indexOf(downloads) === 0 || a.href === 'https://github.com/SkyG-Org/Looprails/releases') click(a);
        });
        click(extra($('#install'), downloads + 'looprail-windows-amd64'));
        $$('#hero .cta a').forEach(click);
        click(extra($('#hero .cta'), '#why'));
        click($('a[href="guide/#examples"]'));
        click($('#pause'));
        click($('#pause'));
        click($('#kill'));
        click($('#kill'));
        // The browser sends its scroll event on a frame, which under virtual
        // time can come after the sleep ends now that Home builds quickly,
        // and the depth event for Read is then never sent. So each scroll is
        // told to the page at once, as home.js does.
        $('#read').scrollIntoView({ block: 'start', behavior: 'instant' });
        window.dispatchEvent(new Event('scroll'));
        await sleep(400);
        scrollTo({ top: 0, behavior: 'instant' });
        window.dispatchEvent(new Event('scroll'));
        await sleep(400);
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
        window.dispatchEvent(new PageTransitionEvent('pagehide'));
    }

    async function check() {
        // A page follows no link the checks click.
        window.addEventListener('click', function (e) { e.preventDefault(); });
        click(document.querySelector('header.top a.github'));
        if (document.body.classList.contains('page-landing')) await drive();
        await sleep(300);
        must(document.cookie === '', 'the page set a cookie: ' + document.cookie);
        must(localStorage.length === 0, 'the page stored ' + Object.keys(localStorage).join(', ') + ' in localStorage');
        var kept = Object.keys(sessionStorage).filter(function (k) { return k !== 'looprail-release'; });
        must(kept.length === 0, 'the page stored ' + kept.join(', ') + ' in sessionStorage');
        posts.forEach(function (init) {
            must(init.method === 'POST' && init.keepalive === true && init.credentials === 'omit', 'a post is not a keepalive POST without credentials: ' + JSON.stringify(init));
        });
        must(!query.has('quiet') || posts.length === 0, 'the page posted ' + posts.length + ' events: ' + posts.map(function (p) { return p.body; }).join(' '));
        var problems = window.testProblems();
        must(problems.length === 0, problems.join('; '));
    }

    window.addEventListener('load', function () {
        setTimeout(function () {
            check().then(
                function () { document.body.dataset.test = 'passed'; },
                function (e) { document.body.dataset.failure = e.message; },
            );
        }, 500);
    });
})();
