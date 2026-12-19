// Identifiants uniques et horodatage des enregistrements.

/** Identifiant unique (UUID version 4). */
export function uuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Repli si la page n'est pas servie en HTTPS (randomUUID y est indisponible).
  const o = c.getRandomValues(new Uint8Array(16));
  o[6] = (o[6] & 0x0f) | 0x40;
  o[8] = (o[8] & 0x3f) | 0x80;
  const h = [...o].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Date et heure courantes au format ISO (UTC), pour creeLe, modifieLe et supprimeLe. */
export function horodatage() {
  return new Date().toISOString();
}
