// Lecture et écriture d'archives zip (un fichier .xlsx est une archive zip de fichiers XML).
// Sans bibliothèque : la décompression et la compression utilisent DecompressionStream et
// CompressionStream (« deflate-raw »), présents dans les navigateurs récents et dans Node.
// Module sans dépendance au navigateur (testé dans Node).

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_FIN = 0x06054b50;
const DRAPEAU_UTF8 = 0x0800;
const DRAPEAU_DESCRIPTEUR = 0x0008;

export class ErreurZip extends Error {}

// ------------------------------------------------------------ CRC-32

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(octets) {
  let c = 0xffffffff;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ------------------------------------------------------------ compression

async function transformer(octets, flux) {
  const sortie = new Blob([octets]).stream().pipeThrough(flux);
  return new Uint8Array(await new Response(sortie).arrayBuffer());
}

export function decompresser(octets) {
  return transformer(octets, new DecompressionStream('deflate-raw'));
}

export function compresser(octets) {
  return transformer(octets, new CompressionStream('deflate-raw'));
}

// ------------------------------------------------------------ lecture

const decodeurUtf8 = new TextDecoder('utf-8');
const encodeurUtf8 = new TextEncoder();

/** Nom d'un fichier de l'archive : UTF-8 si le drapeau le dit, sinon octets simples. */
function lireNom(octets, utf8) {
  if (utf8) return decodeurUtf8.decode(octets);
  let s = '';
  for (const o of octets) s += String.fromCharCode(o);
  return s;
}

/**
 * Lit la table des matières d'une archive zip.
 * Renvoie la liste des entrées, dans l'ordre de l'archive :
 * { nom, methode, crc, taille, tailleCompressee, heure, date, drapeaux, attributsExternes, versionFaite, brut }
 * où brut est la donnée compressée telle quelle (pour la recopier sans la toucher).
 */
export function lireZip(octets) {
  if (!(octets instanceof Uint8Array)) octets = new Uint8Array(octets);
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  // La fin de la table des matières est dans les derniers octets (commentaire éventuel après).
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 22 - 65535); i--) {
    if (vue.getUint32(i, true) === SIG_FIN) { fin = i; break; }
  }
  if (fin < 0) throw new ErreurZip('Ce fichier n’est pas une archive zip (.xlsx) lisible.');
  const nombre = vue.getUint16(fin + 10, true);
  const debutTable = vue.getUint32(fin + 16, true);
  if (debutTable === 0xffffffff || nombre === 0xffff) throw new ErreurZip('Archive trop grande (format zip64 non pris en charge).');
  const entrees = [];
  let p = debutTable;
  for (let n = 0; n < nombre; n++) {
    if (p + 46 > octets.length || vue.getUint32(p, true) !== SIG_CENTRAL) throw new ErreurZip('Table des matières de l’archive abîmée.');
    const versionFaite = vue.getUint16(p + 4, true);
    const drapeaux = vue.getUint16(p + 8, true);
    const methode = vue.getUint16(p + 10, true);
    const heure = vue.getUint16(p + 12, true);
    const date = vue.getUint16(p + 14, true);
    const crc = vue.getUint32(p + 16, true);
    const tailleCompressee = vue.getUint32(p + 20, true);
    const taille = vue.getUint32(p + 24, true);
    const lnNom = vue.getUint16(p + 28, true);
    const lnExtra = vue.getUint16(p + 30, true);
    const lnComm = vue.getUint16(p + 32, true);
    const attributsExternes = vue.getUint32(p + 38, true);
    const posLocale = vue.getUint32(p + 42, true);
    const nom = lireNom(octets.subarray(p + 46, p + 46 + lnNom), drapeaux & DRAPEAU_UTF8);
    p += 46 + lnNom + lnExtra + lnComm;
    if (posLocale + 30 > octets.length || vue.getUint32(posLocale, true) !== SIG_LOCAL) {
      throw new ErreurZip(`Fichier « ${nom} » introuvable dans l’archive.`);
    }
    const debutDonnees = posLocale + 30 + vue.getUint16(posLocale + 26, true) + vue.getUint16(posLocale + 28, true);
    if (debutDonnees + tailleCompressee > octets.length) throw new ErreurZip(`Fichier « ${nom} » coupé.`);
    entrees.push({
      nom, methode, crc, taille, tailleCompressee, heure, date, drapeaux, attributsExternes, versionFaite,
      brut: octets.subarray(debutDonnees, debutDonnees + tailleCompressee),
    });
  }
  return entrees;
}

/** Contenu décompressé d'une entrée, vérifié par son CRC. */
export async function extraire(entree) {
  let donnees;
  if (entree.methode === 0) donnees = entree.brut.slice();
  else if (entree.methode === 8) donnees = await decompresser(entree.brut);
  else throw new ErreurZip(`Compression non prise en charge pour « ${entree.nom} ».`);
  if (donnees.length !== entree.taille || crc32(donnees) !== entree.crc) {
    throw new ErreurZip(`Le fichier « ${entree.nom} » de l’archive est abîmé.`);
  }
  return donnees;
}

export async function extraireTexte(entree) {
  return decodeurUtf8.decode(await extraire(entree));
}

// ------------------------------------------------------------ écriture

/** Heure et date au format zip (MS-DOS), à l'heure locale. */
export function heureDos(d = new Date()) {
  return {
    heure: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Fabrique une archive zip. entrees : liste, dans l'ordre voulu, de
 *  - { entree } : une entrée lue par lireZip, recopiée octet pour octet ;
 *  - { nom, donnees, modele? } : un nouveau contenu (Uint8Array ou texte), compressé ici ;
 *    modele (facultatif) = l'entrée d'origine, dont on garde la date et les attributs.
 */
export async function ecrireZip(entrees, maintenant = new Date()) {
  const dos = heureDos(maintenant);
  const prets = [];
  for (const e of entrees) {
    if (e.entree) {
      const o = e.entree;
      prets.push({
        nomOctets: encodeurUtf8.encode(o.nom), utf8: (o.drapeaux & DRAPEAU_UTF8) !== 0 || /[^\x20-\x7e]/.test(o.nom),
        methode: o.methode, crc: o.crc, taille: o.taille, brut: o.brut,
        heure: o.heure, date: o.date, attributsExternes: o.attributsExternes, versionFaite: o.versionFaite,
        drapeaux: o.drapeaux & ~DRAPEAU_DESCRIPTEUR,
      });
    } else {
      const donnees = typeof e.donnees === 'string' ? encodeurUtf8.encode(e.donnees) : e.donnees;
      const brut = await compresser(donnees);
      const m = e.modele;
      prets.push({
        nomOctets: encodeurUtf8.encode(e.nom), utf8: /[^\x20-\x7e]/.test(e.nom),
        methode: 8, crc: crc32(donnees), taille: donnees.length, brut,
        heure: m ? m.heure : dos.heure, date: m ? m.date : dos.date,
        attributsExternes: m ? m.attributsExternes : 0, versionFaite: m ? m.versionFaite : 20,
        drapeaux: m ? (m.drapeaux & 0x0006) : 0,
      });
    }
  }
  let tailleLocale = 0;
  let tailleTable = 0;
  for (const p of prets) {
    if (p.utf8) p.drapeaux |= DRAPEAU_UTF8;
    tailleLocale += 30 + p.nomOctets.length + p.brut.length;
    tailleTable += 46 + p.nomOctets.length;
  }
  const sortie = new Uint8Array(tailleLocale + tailleTable + 22);
  const vue = new DataView(sortie.buffer);
  let pos = 0;
  for (const p of prets) {
    p.position = pos;
    vue.setUint32(pos, SIG_LOCAL, true);
    vue.setUint16(pos + 4, 20, true);
    vue.setUint16(pos + 6, p.drapeaux, true);
    vue.setUint16(pos + 8, p.methode, true);
    vue.setUint16(pos + 10, p.heure, true);
    vue.setUint16(pos + 12, p.date, true);
    vue.setUint32(pos + 14, p.crc, true);
    vue.setUint32(pos + 18, p.brut.length, true);
    vue.setUint32(pos + 22, p.taille, true);
    vue.setUint16(pos + 26, p.nomOctets.length, true);
    vue.setUint16(pos + 28, 0, true);
    sortie.set(p.nomOctets, pos + 30);
    sortie.set(p.brut, pos + 30 + p.nomOctets.length);
    pos += 30 + p.nomOctets.length + p.brut.length;
  }
  const debutTable = pos;
  for (const p of prets) {
    vue.setUint32(pos, SIG_CENTRAL, true);
    vue.setUint16(pos + 4, p.versionFaite, true);
    vue.setUint16(pos + 6, 20, true);
    vue.setUint16(pos + 8, p.drapeaux, true);
    vue.setUint16(pos + 10, p.methode, true);
    vue.setUint16(pos + 12, p.heure, true);
    vue.setUint16(pos + 14, p.date, true);
    vue.setUint32(pos + 16, p.crc, true);
    vue.setUint32(pos + 20, p.brut.length, true);
    vue.setUint32(pos + 24, p.taille, true);
    vue.setUint16(pos + 28, p.nomOctets.length, true);
    vue.setUint16(pos + 30, 0, true);
    vue.setUint16(pos + 32, 0, true);
    vue.setUint16(pos + 34, 0, true);
    vue.setUint16(pos + 36, 0, true);
    vue.setUint32(pos + 38, p.attributsExternes, true);
    vue.setUint32(pos + 42, p.position, true);
    sortie.set(p.nomOctets, pos + 46);
    pos += 46 + p.nomOctets.length;
  }
  vue.setUint32(pos, SIG_FIN, true);
  vue.setUint16(pos + 8, prets.length, true);
  vue.setUint16(pos + 10, prets.length, true);
  vue.setUint32(pos + 12, pos - debutTable, true);
  vue.setUint32(pos + 16, debutTable, true);
  return sortie;
}
