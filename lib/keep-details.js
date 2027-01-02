// One time only, on the official site's database: the place, the times and the texts that name
// them used to live in files of this repository (public/config.js, public/i18n.js). They are kept
// in the database from now on, so this copies them there, once, wherever the couple has not
// written their own. After the official site has run it, this file is deleted.
const INFO = {
  date: '2027-07-17T16:00:00-03:00',
  rsvpDeadline: '2027-06-17',
  cityShort: 'Formosa, GO',
  ceremony: { time: '16h', place: 'Espaço Somnium', address: 'Via 18, 300, Chácara St. Sul, Formosa, GO', mapsUrl: 'https://maps.app.goo.gl/K8z4R4vAFTibRzS39' },
  party: { place: 'Espaço Somnium', address: 'Via 18, 300, Chácara St. Sul, Formosa, GO', mapsUrl: 'https://maps.app.goo.gl/K8z4R4vAFTibRzS39' },
};
const TEXTS = {
  pt: {
    'hero.where': 'Cerimônia às 16h · Formosa, Goiás',
    'letter.p2': 'No dia 17 de julho dizemos sim em Formosa, Goiás, em plena estação dos ipês. Logo depois começamos uma vida nova no México.',
    'day.travelTag': '80 km',
    'day.travelText': 'Formosa fica a 80 km de Brasília, cerca de 1 hora de carro pela BR-020. O aeroporto mais próximo é o de Brasília (BSB).',
    'footer.text': 'Qualquer dúvida sobre o dia, é só chamar no WhatsApp. Mal podemos esperar para te ver em Formosa.',
  },
  en: {
    'hero.where': 'Ceremony at 4 pm · Formosa, Goiás, Brazil',
    'letter.p2': 'On 17 July we say yes in Formosa, Goiás, right in the season when the ipê trees bloom. Soon after, we start a new life in Mexico.',
    'day.travelTag': '80 km',
    'day.travelText': 'Formosa is 80 km from Brasília, about an hour by car on the BR-020. The nearest airport is Brasília (BSB).',
    'footer.text': 'Any questions about the day, just message us on WhatsApp. We can’t wait to see you in Formosa.',
  },
  es: {
    'hero.where': 'Ceremonia a las 16 h · Formosa, Goiás, Brasil',
    'letter.p2': 'El 17 de julio decimos que sí en Formosa, Goiás, en plena temporada de los ipês en flor. Poco después empezamos una vida nueva en México.',
    'day.travelTag': '80 km',
    'day.travelText': 'Formosa está a 80 km de Brasilia, cerca de una hora en coche por la BR-020. El aeropuerto más cercano es el de Brasilia (BSB).',
    'footer.text': 'Cualquier duda sobre el día, escríbenos por WhatsApp. Tenemos muchas ganas de verte en Formosa.',
  },
};

export async function keepDetails(db) {
  if (await db.get(`SELECT value FROM settings WHERE key = 'site_details_kept'`)) return;
  const row = await db.get(`SELECT value FROM settings WHERE key = 'site'`);
  let site = {};
  try { site = JSON.parse(row?.value || '{}') || {}; } catch { site = {}; }
  const kept = [];
  const info = { ...site.info };
  for (const [key, value] of Object.entries(INFO)) {
    if (typeof value === 'string') {
      if (info[key] === undefined || info[key] === '') { info[key] = value; kept.push(key); }
      continue;
    }
    // A place: what the couple wrote, and the old value for each part they left as it was.
    const own = Object.fromEntries(Object.entries(info[key] || {}).filter(([, v]) => v !== undefined && v !== ''));
    const merged = { ...value, ...own };
    if (JSON.stringify(merged) !== JSON.stringify(info[key])) kept.push(key);
    info[key] = merged;
  }
  const texts = { ...site.texts };
  for (const [lang, words] of Object.entries(TEXTS)) {
    texts[lang] = { ...texts[lang] };
    for (const [key, text] of Object.entries(words)) {
      if (!texts[lang][key]) { texts[lang][key] = text; kept.push(`${lang}:${key}`); }
    }
  }
  const upsert = 'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';
  await db.run(upsert, ['site', JSON.stringify({ ...site, info, texts })]);
  await db.run(upsert, ['site_details_kept', new Date().toISOString()]);
  console.log(`  Place, times and their texts are now kept in the database (${kept.length} copied: ${kept.join(', ') || 'none'})`);
}
