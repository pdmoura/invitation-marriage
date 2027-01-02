// The thank-you page (obrigado.html): who to thank, how the gift came, and a word to the couple.
(() => {
  const params = new URLSearchParams(location.search);
  const method = params.get('metodo');
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const lang = ['pt', 'en', 'es'].find((l) => l === params.get('lang')) || read('wedding-lang') || 'pt';
  const dict = window.I18N[lang] || window.I18N.pt;
  const t = (k, v = {}) => String(dict[k] ?? window.I18N.pt[k]).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
  document.documentElement.lang = dict.locale;

  let guest = {};
  try { guest = JSON.parse(sessionStorage.getItem('wedding-guest')) || {}; } catch {}
  const token = guest.code; // the gift came from someone's invitation
  const back = document.querySelector('[data-back]');
  back.textContent = t(token ? 'thanks.back' : 'thanks.backSite');
  back.href = token ? `/c/${token}` : `/${lang}`;

  // Card payments: confirm with Stripe so the gift shows up in the admin panel even without a webhook.
  const sessionId = params.get('session_id');
  // Asked again a few times if the answer is not there yet (Stripe's own notice usually arrives first).
  const confirmCard = async (tries = 3) => {
    const paid = await fetch(`/api/checkout/confirm?session_id=${encodeURIComponent(sessionId)}`).then((r) => (r.ok ? r.json() : r.status === 429 || r.status >= 500 ? {} : { paid: true })).then((d) => d.paid).catch(() => false);
    if (!paid && tries > 1) setTimeout(() => confirmCard(tries - 1), 4000);
  };
  if (method === 'cartao' && sessionId) confirmCard();

  window.Look.photos(window.SITE || {});
  document.querySelectorAll('[data-t]').forEach((el) => { el.textContent = t(el.dataset.t); });
  const title = document.querySelector('[data-title]');
  const first = (guest.name || '').trim().split(/\s+/)[0];
  title.textContent = first ? t('thanks.titleName', { name: first }) : t('thanks.title');
  document.querySelector('[data-text]').textContent = method === 'pix' ? t('thanks.pixText') : t('thanks.text');
  // The note "já fiz o Pix" did not reach the couple's list: ask the giver to tell them.
  if (method === 'pix' && params.get('aviso') === '0') document.querySelector('[data-text]').append(` ${t('thanks.pixTell')}`);

  // The couple's number only comes to guests: ask for it with their code.
  const showChat = () => {
    const { whatsapp } = window.WEDDING;
    if (!whatsapp) return;
    if (method === 'pix') document.querySelector('[data-text]').append(` ${t('thanks.pixAsk')}`);
    const msg = [t('thanks.waMsg'), guest.name ? `— ${guest.name}` : null, guest.message ? `\n"${guest.message}"` : null].filter(Boolean).join('\n');
    const a = document.querySelector('[data-whatsapp]');
    a.href = `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}`;
    a.hidden = false;
  };
  if (token && !window.WEDDING.whatsapp) document.head.append(Object.assign(document.createElement('script'), { src: `/config.js?c=${encodeURIComponent(token)}`, onload: showChat }));
  else showChat();
  window.Look.show(document.querySelectorAll('[data-photo]'));
})();
