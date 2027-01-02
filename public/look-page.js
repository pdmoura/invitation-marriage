// The couple's colours, background and fonts, before the page is drawn (see look.js). A file of its
// own because the site only runs scripts that are files: none is written inside a page.
Look.page();
// Someone without an invitation never sees the parts that are only for guests, not even for the
// moment before the rest of the scripts arrive (app.js has the last word once it knows the invite).
if (window.SITE && window.SITE.guest === false) document.documentElement.classList.add('is-public');
