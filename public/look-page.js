// The page starts as the open site (class is-public, written in the file): the parts that are only
// for guests show once an invitation is known, never before, and not at all if a script fails to
// arrive. app.js has the last word once it has read the invite.
document.documentElement.classList.toggle('is-public', !(window.SITE && window.SITE.guest));
// The couple's colours, background and fonts, before the page is drawn (see look.js). A file of its
// own because the site only runs scripts that are files: none is written inside a page.
Look.page();
