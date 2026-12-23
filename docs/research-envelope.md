# Research: opening animations for digital invitations

Collected in December 2026 for the `/conceitos` prototypes. Dribbble, CodePen and Instagram pages block automated reading, so their notes come from search results; Greenvelope, Framer, 21st.dev and Punchbowl pages were read directly.

## References

| Reference | What to take from it |
|---|---|
| [Mail Opening Animation for Wedding Party Invitation · shintaro](https://dribbble.com/shots/5557502-Mail-Opening-Animation-for-Wedding-Party-Invitation) | A real wedding card opened in one continuous motion. |
| [Envelope Open Animation with Hearts · Josh Nichols](https://dribbble.com/shots/14338109-Envelope-Open-Animation-with-Hearts) | Pure CSS; small particles rise with the letter. |
| [Envelope and card animation · Daryna Dovha](https://dribbble.com/shots/6065829-Envelope-and-card-animation) | The card leaves the envelope and becomes the main surface (what concept A does). |
| [Slide to unwrap animation · Max Rudberg](https://dribbble.com/shots/234474-Slide-to-unwrap-animation) | A ribbon untied by a gesture (concept B). |
| [Tag: envelope-opening](https://dribbble.com/tags/envelope-opening) | More envelope shots. |
| [Greenvelope animated envelopes](https://card.greenvelope.com/resources/animated-envelope-invitations) | Name on the envelope, stamp, flap lifts past a patterned liner. Details, map, calendar and RSVP on the same page, no login. The hosts see who opened their card. |
| [Framer · Invitation Reveal](https://www.framer.com/marketplace/components/invitation-reveal/) | Wax or foil seal, choice of liner, a replay link. Keyboard opening, focus moves to the card, reduced motion gets a short fade. |
| [Framer · Bordeaux](https://www.framer.com/marketplace/templates/bordeaux/) | Breaking the seal starts it; a 3D flap; then story-style screens with RSVP. |
| [21st.dev · Envelope scroll to open with ribbon](https://21st.dev/@cathedral/components/le-invite-scroll-to-unwrap.md) | Scroll unties a silk ribbon, opens a textured envelope and reveals vellum (three.js). |
| [Punchbowl help](https://help.punchbowl.com/article/396-why-didnt-i-see-the-envelope-animation) | The animation plays once per guest and is skipped on slow connections and old browsers. |
| INVIT ([YouTube](https://www.youtube.com/@Invitdesigns)) | Brazilian studio known for "convite com envelope abrindo", with clickable icons for maps and video. |
| Instagram: [@convitedigital_interativo](https://www.instagram.com/convitedigital_interativo/), [@clique.convite](https://www.instagram.com/clique.convite/), [@celebreconvite](https://www.instagram.com/celebreconvite/), [@convite.de.casamento](https://www.instagram.com/convite.de.casamento/) | Brazilian interactive invites: envelope, RSVP, map, Pix. |

## Motion choices used in concept A

- Only `transform` and `opacity` are animated; the flap has its own `perspective()` so the envelope stays flat and `z-index` swaps work (inside `preserve-3d`, Safari ignores z-index).
- The flap passes behind the letter exactly halfway through its turn (90°).
- The letter is clipped only at the envelope's bottom edge, so it can rise out of the pocket.
- Sequence: seal pressed (130 ms) and cracked in two → flap 820 ms `cubic-bezier(.62,0,.32,1)` → letter rises 950 ms with a slight sway → the envelope falls away while the letter settles → the letter unfolds like an accordion (two folds of 820 ms, 470 ms apart).
- `Pular` skips everything; `prefers-reduced-motion` makes every step instant.

## What Brazilian digital invites usually include after the reveal

RSVP (often per family member), map / Waze, countdown, the couple's song, dress code, a gift list with Pix "sem taxa", add-to-calendar, the couple's Instagram.

Common mistakes:
- the animation fails or is slow in WhatsApp's in-app browser;
- the RSVP is buried several screens down;
- music autoplays without a tap and gets blocked;
- there is no way to skip or replay;
- the link preview is missing;
- Pix is pushed too hard (it should be a gentle, optional section with copy-and-paste plus a QR code).
