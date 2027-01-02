// ✏️ The wedding as it starts out: names and day. Everything here can be changed in the admin
// (Site › Data e locais), and that is where the place and the times belong: they are kept in the
// database and only reach guests with an invitation. This file is in the repository, so nothing
// that must stay between the couple and their guests goes in it.
// The browser gets it, with the couple's changes on top, from /config.js (see lib/site.js).
export const WEDDING = {
  couple: { first: 'Pedro', second: 'Sara' },
  // The day, with the local time zone offset (Goiás = UTC-3). The hour is set in the admin.
  date: '2027-07-17T12:00:00-03:00',
  rsvpDeadline: '2027-06-17',
  cityShort: '',
  ceremony: { time: '', place: '', address: '', mapsUrl: '' },
  // time: empty = right after the ceremony
  party: { time: '', place: '', address: '', mapsUrl: '' },
  dressCode: {
    pt: 'Esporte fino e colorido: venha com a sua cor favorita. O branco fica só para a noiva.',
    en: 'Smart casual and colorful: wear your favorite color. White is just for the bride.',
    es: 'Formal ligero y con color: ven con tu color favorito. El blanco es solo para la novia.',
  },
  // WhatsApp number for guests' questions and gift notes: set it as WHATSAPP on the server or in
  // the admin. Without a number, the links don't show.
  whatsapp: '',
};
