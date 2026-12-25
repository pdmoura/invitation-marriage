// Who is in each invite. The guest list is made of people; an invite is one person or a family that
// shares one link. Stored on the invite: guest_names (one per line), guest_phones (JSON, same order)
// and guest_lead (the position of who receives the link; their number is the invite's phone).

export const storedNames = (text) => String(text ?? '').split('\n').map((n) => n.trim()).filter(Boolean);

// "Joana e família" is not two people called "Joana" and "família".
const NOT_A_NAME = /^(fam[ií]li[ay]|family|filh[oa]s?|hij[oa]s?|kids|children|espos[oa]|marido|wife|husband|convidad[oa]s?|invitad[oa]s?|guests?|cia\.?)$/i;

// Everyone in an invite: [{ name, phone, seats, lead }]. Without names written down it is the invite's
// own name, for all its seats ("John & Mary" for 2 is John and Mary).
export function peopleOf(invite, splitNames) {
  const names = storedNames(invite.guest_names);
  if (names.length) {
    let phones = [];
    try { phones = JSON.parse(invite.guest_phones || '[]') || []; } catch { /* no phones, then */ }
    return names.map((name, i) => {
      const lead = invite.guest_lead === i;
      return { name, phone: (lead ? invite.phone : phones[i]) || null, seats: 1, lead };
    });
  }
  const seats = Number(invite.seats);
  const parts = splitNames(invite.name);
  if (seats > 1 && parts.length === seats && !parts.some((p) => NOT_A_NAME.test(p))) {
    return parts.map((name) => ({ name, phone: null, seats: 1, lead: false }));
  }
  return [{ name: invite.name, phone: invite.phone || null, seats, lead: true }];
}

// The columns for these people. One person with the invite's own name needs none of them, so renaming
// the invite renames the person.
export function peopleColumns(people, lead, inviteName) {
  if (!people.length || (people.length === 1 && people[0].name === inviteName)) return { guest_names: null, guest_phones: null, guest_lead: null };
  return {
    guest_names: people.map((p) => p.name).join('\n'),
    guest_phones: people.some((p) => p.phone) ? JSON.stringify(people.map((p) => p.phone || null)) : null,
    guest_lead: Number.isInteger(lead) && people[lead] ? lead : null,
  };
}

// What is left of an invite after some of its people went to another one. `null` = nobody: it ends.
export function withoutPeople(invite, people, gone) {
  const left = people.filter((p) => !gone.includes(p));
  const seats = Number(invite.seats) - gone.reduce((n, p) => n + p.seats, 0);
  if (!left.length && seats <= 0) return null;
  // The number on the invite was of someone who left: use what is known of who stayed.
  const leadLeft = gone.some((p) => p.lead);
  const lead = leadLeft ? Math.max(0, left.findIndex((p) => p.phone)) : left.findIndex((p) => p.lead);
  const name = left.length === 1 && seats <= 1 ? left[0].name : invite.name;
  const next = Math.max(1, left.length, seats);
  return {
    name,
    seats: next,
    phone: leadLeft ? left[lead]?.phone || null : invite.phone,
    confirmed_count: invite.status === 'yes' ? next : 0,
    ...peopleColumns(left, lead, name),
  };
}
