# 💍 Pedro & Sara — 17.07.2027

Wedding website with:

- **An opening per guest**: each guest's personal link (`…/c/<code>`) opens with the invitation the couple chose in the admin (see *Opening concepts* below), addressed to that guest. The main address (`/`) goes straight to the site, with no intro; the footer's "Abrir o convite de novo" plays the guest's opening again.
- **Three languages per guest**: Portuguese, English or Spanish, chosen per invite in the admin. Dates, buttons and gifts all follow it. A small PT · EN · ES switch in the footer lets guests change it.
- **One-tap RSVP**: the invite shows the exact number of people you reserved (e.g. *Joana e família — 4*). Guests only tap **Confirmar presença** or **Não poderei ir**.
- **Gifts as contributions** (you're moving to Mexico, so no physical gifts). Per invite, choose:
  - **Lista de presentes**: light-hearted gifts with photos plus "valor livre", edited in the admin (name, description, photo, price, order). A family can get its own price for any item. Tapping **Presentear** opens one window with the gift, name and **Pix** or **card** right away, with no cart.
  - **Só contribuição**: a single card explaining the move to Mexico, with one button. It opens the same window with suggested amounts (R$ 100 … R$ 1.000), Pix or card, then the thank-you page.
- **Public gift page** at `/presentes`: the same list with Pix and card, for anyone, including people who weren't invited. It has its own WhatsApp preview title.
- **Couple's admin panel** at `/admin`: guests (families grouped into one invite and one link), language and gift style per invite, who opened, who confirmed, the gift list, and money received.
- **Smooth, subtle motion**: Lenis smooth scrolling on desktop (native on phones), gentle reveals, image wipes, light parallax, a word-by-word statement. All of it is off for people who prefer reduced motion.

![Convite](docs/screenshots/01-convite.jpg)

More in [`docs/screenshots/`](docs/screenshots); design references in [`docs/inspiration.md`](docs/inspiration.md).

## Opening concepts (branch `research`)

`/conceitos` shows three ways to open the invitation, side by side in phone frames. Each opens on the guest's own link (`/conceitos/envelope?c=<code>`), shows the date and both venues right after the reveal, asks for the RSVP in one tap, then offers Pix, "save to calendar" and the full site:

- **A · Envelope com lacre** (`/conceitos/envelope`): the wax seal cracks, the flap swings up over an ipê liner, the letter slides out and unfolds in thirds (names → date and venues → RSVP).
- **B · Fita e papel vegetal** (`/conceitos/fita`): a card under vellum, tied with a satin ribbon and a name tag; one tap unties it and the vellum lifts.
- **C · Postal do cerrado** (`/conceitos/postal`): the couple's photo as a postcard with an ipê stamp; one tap turns it over to the details.

**Choosing one.** In the admin, **Site → Abertura** sets how every guest link (`/c/<code>`) opens: Envelope com lacre (the default), Fita e papel vegetal or Postal do cerrado. A link that doesn't exist goes to the full site. The change applies at once, with no deploy. To give one guest a different opening, use **Convidados → (tap the guest) → Abertura**; "Igual aos outros" follows the general choice. Every opening leads on to the full site (`/c/<code>?noenvelope`).

**The general link, for people who weren't invited.** The main address shows only the names, the day, the countdown, the letter and the gift list, the same for everyone who opens it (also in a browser that opened an invitation before, or logged in to the admin). `/` follows the visitor's language; `/pt`, `/en` and `/es` are the same page in that one, with a link preview to match: the admin's home has the three to copy. An invitation is only ever the guest's own link, `/c/<code>`. The place, the times, the dress code, the couple's WhatsApp number and anything about replying are left out of the page and also of `/config.js`, which sends them only with a valid invite code (`/config.js?c=<code>`) or to the logged-in admin.

**The letter.** Everyone reads the same one (Site → Textos), unless an invite has its own: **Convidados → (invite) → Carta para este convidado**. Blank lines split paragraphs and `{nome}` becomes the invite's name.

**Currencies.** Prices are kept in reais and shown in the currency of the language on screen: reais in Portuguese, dollars in English, Mexican pesos in Spanish, at the rates in the **Presentes** tab. An invite can be set to another currency; that choice holds while it is read in its own language. Guests are charged what they saw.

**The countdown.** The bar at the top stays in view with a flip clock (`public/contagem.js`): guests count down to the ceremony, the general link to the start of the day, since it doesn't tell the time.

**The kittens in the corner.** On the full site, guests with an invite see two small kittens, the groom and the bride, holding an envelope, with a short question (editable in Site → Textos). A tap opens the reply right there. After a yes they cheer and he kisses her; after a no they hug; then they cuddle, smaller, one tap away to change the answer. They never show to people without an invite, and step aside at the reply section. `public/gatinhos.js` bends nine drawings (`public/img/gatinhos`) into one another with WebGL; without it, or with reduced motion, the drawings simply change.

**From the invitation to the site.** The open invitation shows only names, date and place: no reply buttons, so nobody has to decide on the spot. After about 4 seconds it comes closer and becomes the card at the top of the full site (a view transition between the two pages; older browsers get a simple zoom and fade), where the guest replies through the page or the kittens. The time stops while the guest touches the letter or looks at the map. "Pular" goes straight to the site, and phones set to reduce motion get a button instead.

**Its look.** **Site → Cores e fundo** changes the background, the colours and the fonts, with a live preview. Two tabs, **Site todo** and **Abertura**, have a background and colours each; the fonts are shared. When the two differ, a button copies the look of one to the other.

- **Background.** Nine photographed ones (linen, marble, wood, leaf shadows, dried flowers, tiles, lace, clay, velvet), in their own colour or painted with the couple's **Fundo**, or **Sua foto**: a photo of theirs, with **Suavizar a foto** to lay the background colour over it. On the site it can cover the whole page or leave the letter and the gifts on their own colours. To add a ready-made one, put `<id>.jpg` and `<id>-mini.jpg` in `public/conceitos/img/fundos` and a line in `TEXTURES` (`public/conceitos/colors.js`).
- **Colours.** A ready-made set or one by one (background, paper, letters, names, details, buttons and their letters, and the background of each part of the page), with the picker or a code (`#7a1f3d`). Words over each colour turn dark or light by themselves to stay readable.
- **Fonts.** Twenty from Google Fonts: one for titles, one for texts, and any passage on its own (names, date, letter, gifts, buttons…). Each is resized by its measured width so it fits where the original did. The list is `FONTS` in `public/look.js`; `lib/site.js` reads that file to know what is valid.

**Its colours.** In the same card there are ready-made sets (Oliva, Terracota, Vinho, Marinho, Rosa antigo, Lavanda) and one picker per colour: background, envelope, paper, wax seal, buttons and ribbon. The preview changes while you choose; guests see it once you save. One palette serves the three openings (`public/conceitos/colors.js`): photographed pieces (linen, wax, satin) are repainted keeping their light and shade, and text colours follow on their own so everything stays readable. The envelope's **lining** has nine patterns (`LINERS`) and two colours; until one is chosen, its colour goes along with the buttons'. In the admin, choosing it lifts the flap in the preview.

**The link's preview.** **Site → Prévia do link** edits the card WhatsApp shows under a link (title, text and photo) for the invitations and the general link (in each language; `{nome}` becomes the guest's name) and for the gift list. One guest can have their own under **Convidados → (tap the guest) → Prévia do link**; empty fields follow the general one. Photos are cropped to 1200×630 in the browser. The server writes the tags into each page (`lib/share.js`). WhatsApp keeps a preview for a while, so links already sent may still show the old one.

**Translating gifts.** `public/gift-translate.js` sends the gift's name and description, straight from the couple's browser, to [MyMemory](https://mymemory.translated.net/) (free, no key, about 5,000 characters a day per internet address, roughly 20 to 60 gifts). Nothing about guests goes there. If it doesn't answer, the gift is saved as written, everyone reads the original, and **Presentes** shows a **Traduzir agora** button.

**Keeping the database awake.** `.github/workflows/keep-awake.yml` reads the gift list once a day, so the free Supabase project isn't paused. GitHub emails the repository's owner if a visit fails.

Add `&slow=4` to any concept to watch the motion four times slower. Research notes: [`docs/research-envelope.md`](docs/research-envelope.md).

The stationery is photographed or painted, not drawn in CSS. The optimized images in `public/conceitos/img/` are what the pages load (1.2 MB in all); the full-size originals stay in `img/src/`, which git ignores.

| Image | Made with | Used in |
|---|---|---|
| `paper-800w.jpg` (cotton rag paper) | ChatGPT image (imagegen MCP) | every letter and card, and the envelope in A |
| `linen-640w.jpg` (blue linen tablecloth) | ChatGPT image | the table under A |
| `liner-640w.jpg` (ipê flowers on olive) | ChatGPT image | the envelope liner in A |
| `seal-360w.webp` (olive wax seal, "P&S") | ChatGPT image | the seal in A, split in two when it cracks |
| `bow-cut-640w.webp` (terracotta satin bow) | ChatGPT image on chroma green, cut out locally | the bow in B |
| `stamp-320w.webp` (ipê stamp, "BRASIL R$ 1,00") | ChatGPT image | the stamp in C |
| `posy-flow-edit-420w.png` (dried capim-dourado and sempre-vivas) | Google Flow (Nano Banana 3), then edited in Flow: terracotta thread and an ipê flower | tucked under the ribbon in B |

![Generated stationery in the concepts](docs/screenshots/conceitos/05-imagens-geradas.jpg)

## Run locally

```bash
npm install
cp .env.example .env   # set ADMIN_PASSWORD and PIX_KEY at least
npm run dev            # site: http://localhost:3000 · admin: http://localhost:3000/admin
```

```bash
npm test
```

Without `DATABASE_URL`, data goes to a local SQLite file (`data/wedding.db`, git-ignored). `SEED_DEMO=true` creates demo invites (`/c/joana`, `/c/tiojoao`, `/c/john`, `/c/garcia`, `/c/silva`, `/c/vobia`) with a few answers, gifts and one special price (Joana's family pays R$ 300 for the flights share). Use it for previews only.

## How the couple uses it

1. Open `/admin` and log in with `ADMIN_PASSWORD`, then change the password in **Segurança** (the shield). The panel's own password is kept as a hash in the database; changing `ADMIN_PASSWORD` on the server resets a forgotten one.
2. In **Convidados**, tap **Novo convite**: name as it should appear (*Joana e família*), exact number of people, WhatsApp, **language** (PT / EN / ES) and **gifts** (list or contribution only). When it is created, its sheet opens with the link and the WhatsApp button ready.
   Or **Importar lista**: drop an Excel (`.xlsx`), CSV or TXT file. Columns `Nome`, `Família`, `Pessoas`, `WhatsApp`, `Idioma`, `Presentes` are recognised by their header (only the name is required). People with the same `Família` become one invite with one link, named after the family, with everyone listed and the people added up. A preview shows what will be created before you import. A template is one click away, and pasting lines (`Nome; pessoas; telefone; idioma; presentes`) still works; for a family write `Família Silva: João, Maria e Pedro`.
   Already imported people one by one? Put a family together from any invite: **Quem está neste convite → Escolher da lista de convidados**, tick the people (or write a name that isn't on the list), and tap the arrow of who receives the invite. That person gets the only link, on their own WhatsApp, and answers for everyone; their earlier link keeps working, and the other people's separate invites end. **Juntar família** does the same starting from the guest list. Someone taken out of an invite goes back to the list with an invite of their own, unless you untick it. The list can show only families or only people without one.
3. Tap **Enviar** on the invite (or **Link** to copy it). It opens WhatsApp with a ready message, in the guest's language, containing their personal link.
4. Follow along in **Início**:
   - **Para fazer** lists what needs you now (a Pix to check, invites to send or remind, missing photos, venues or music); each line opens the right place.
   - **Respostas** shows who is waiting, coming or not coming. Pending guests who already opened their link come first, with a **Lembrar** button that opens WhatsApp with a reminder in their language.
   - **Novidades** has the latest answers and gifts.
5. **Convidados** has search, sorting and filters (*Confirmados / Aguardando / Não vão / Não abriram*), and **Baixar CSV** for the venue, buffet or seating.
6. **Presentes** tab: tap a gift to edit it, or **Novo presente** to add one (name, description, photo, price, "em cotas", highlight), and use the arrows to reorder. **Ajustar a parte que aparece** frames the gift's photo as the list shows it (4 by 5). Write the name and description in Portuguese, English or Spanish, whichever is easier: saving finds out the language and translates into the other two, and each guest reads the one of their invite. Open the gift again to read or correct the translations under **Idioma e traduções**; a correction stays until the original text changes. Changes show on the site at once. **Copiar link da lista** copies the public `/presentes` page. To give one family a different price, open **Convidados → (tap the family) → Preços deste convite**: that family sees and pays that price, everyone else keeps the normal one. The same sheet sets the invite's **currency** (reais or dollars; English invites start in dollars) and the prices are typed in it. Dollar invites without their own price use **Cotação do dólar**, set in this tab, rounded to whole dollars. **Ver a lista como este convidado** shows the result without marking the invite as opened. Totals are always computed on the server.
7. **Recebidos** tab: every gift with name and message. A Pix the guest says they sent waits on top: check your bank app, then **Confirmar que chegou**. **Registrar presente** adds gifts given outside the site.
8. **Site** tab, everything the guests see:
   - **Textos**: every text of the invitation and the site, in the three languages; *Texto original* puts one back.
   - **Fotos**: tap a photo to change it (applies at once), with captions for the letter's two photos. **Ajustar** crops it like a profile picture: a box over the whole photo, which the site keeps in view on every screen, with the phone, tablet and computer frames shown under it. The original file is kept whole; only the box, `{ x, y, w, h }` in % of the photo, is saved (`Look.seen` and `Look.frame` in `public/look.js`).
   - **Ordem**: move the parts of the site up or down, or switch one off.
   - **Música**: one or more songs (MP3 or M4A, up to 12 MB each), which one starts (the first, a random one on each visit, or always the same) and what comes after it (the others in order, or the same again). Each invite can have its own way (the invite's **Música do convite**). It starts by itself where the browser allows sound, otherwise with the guest's first touch (the tap that opens the invitation), and never stops on the way to the site: the opening turns into the site in the same page (`public/conceitos/base.js`). A round button pauses it for that visit. The volume is `VOLUME` in `public/music.js`.
   - **Cores e fundo**: background, colours and fonts (see above).
   - **Data e locais**, **Abertura**, and **Prévia do link**.

   On a wide screen a phone preview beside it shows the site as a guest sees it, refreshed on every save.

A visitor without a personal link sees the site with no mention of invitations or RSVP.

## Personalize

Most of this is in the admin's **Site** tab. The files below hold the defaults it starts from:

| What | Where |
|---|---|
| Names, date, venues, dress code, WhatsApp, RSVP deadline | The admin (Site › Data e locais): they are kept in the database and only reach guests with an invitation. `lib/wedding.js` holds the starting names and day; never write the place or the times in a file of the repository |
| All texts in PT / EN / ES | `public/i18n.js` |
| Gifts: titles, descriptions (3 languages), prices | `data/gifts.json`; photo = `public/img/gifts/<id>.jpg` |
| Site photos | `public/img/site/*.jpg`. Replace `hero.jpg` with your own couple photo (landscape, ~2000px wide) |
| Colors and fonts | CSS variables at the top of `public/styles.css` |

Photos are free [Unsplash](https://unsplash.com/license) images stored in the repo, so the site doesn't depend on any external image service.

## Security

- **Place and times are never in a file.** They live in the database (admin › Site › Data e locais) and reach only someone with an invitation or the couple. `lib/wedding.js` holds the names and the day; tests fail if a page, a script or a text under `public/` names a map link.
- **The panel's door.** Five wrong passwords from one address and it waits 15 minutes; after twenty from anywhere, one try every 3 seconds (a browser that has logged in before skips that queue). Session cookies are signed, `HttpOnly`, `SameSite=Strict`, and end when the password changes or with "Sair de todos os outros aparelhos".
- **Browser rules on every answer.** A Content-Security-Policy that only runs this site's own script files (no page has a script written in it), HSTS, no framing by other sites, no MIME sniffing.
- **Payments.** Prices are always worked out on the server. A card gift is written down only when Stripe says it is paid, for a session this site opened, and never goes back to unpaid. "Já fiz o Pix" is taken only for a code this site signed. All of it is limited per invite and per visitor (`lib/limits.js`), so nobody fills the list with gifts that were never sent or tries stolen cards through the checkout.
- **Invite codes** can't be found by trying: thirty misses and that visitor gets no invite for ten minutes.
- `npm test` runs `test/security.test.js` with all of the above.

## Payments

- **Prices are computed on the server** from `data/gifts.json`, so nobody can change an amount in the browser.
- **Pix**: static BR Code, always in reais (dollar invites see the converted amount), with the exact total and a `PRESENTE…` reference. Static Pix has no automatic confirmation, so it shows as *Conferir no banco* until you confirm it.
- **Card**: Stripe Checkout in the currency shown (BRL, USD or MXN), in the guest's language. A dollar gift is recorded in dollars and added to the totals in reais at the rate of that moment (Stripe's own payout rate will differ a little). Tried end to end with a Brazilian account's test keys on 2026-12-23: a US$ 120.50 charge settled in reais with 3.99% + R$ 0.39, plus a 2% conversion fee. Recorded automatically via the webhook (`/api/stripe/webhook`) and when the guest reaches the thank-you page.
- Every gift made from a personal link is attached to that invite.

### Stripe setup

1. Create an account at [stripe.com](https://stripe.com) (a Brazilian account settles in BRL to a Brazilian bank).
2. Developers → API keys → put the **secret key** in `STRIPE_SECRET_KEY` (`sk_test_…` to test with card `4242 4242 4242 4242`).
3. Developers → Webhooks → endpoint `https://<your-site>/api/stripe/webhook` with events `checkout.session.completed` and `checkout.session.async_payment_succeeded`; put its signing secret in `STRIPE_WEBHOOK_SECRET`.
4. Optional: `STRIPE_ENABLE_PIX=true` (Pix inside Stripe) and `STRIPE_CARD_INSTALLMENTS=true` (parcelamento).

## Deploy (Render + Supabase, both free tiers)

Render's free web services don't keep files between deploys, so production data must live in Postgres:

1. **Supabase**: create a project → Project Settings → Database → copy the *Session pooler* connection string → `DATABASE_URL`. Tables are created automatically on first start. Every table has row level security on with no policies, so Supabase's own web API can't read the guests' data; the site connects as the owner and isn't affected. Set `SEED_DEMO=false` (or remove it) **before** connecting the database, or the demo guests are saved for good.
2. **Render**: New → Blueprint → this repo (`render.yaml`), then fill `PUBLIC_URL`, `ADMIN_PASSWORD`, `DATABASE_URL`, `PIX_KEY` and the Stripe keys.

Requires Node 22.13+.
