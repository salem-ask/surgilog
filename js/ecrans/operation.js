// Écran « Nouvelle opération » (et modification d'une opération existante).
// Priorité : une saisie en moins d'une minute sur le téléphone.

import { etat, ecrire, lireMeta, metaCompteurs } from '../donnees/depot.js';
import {
  NIVEAUX_PARTICIPATION, RAPPEL_CONFIDENTIALITE, formaterNumero, SORTE_DEPENSE, SORTE_RECU, SORTE_PAYE_POUR_MOI,
} from '../donnees/modele.js';
import {
  normaliserBrouillon, verifierBrouillon, preparerEnregistrement, preparerSuppression, brouillonDepuisOperation,
} from '../donnees/operations.js';
import { specialiteDe } from '../calculs/calculs.js';
import { lieeA } from '../calculs/finances.js';
import { stagesDates, stageDe, nomStage, HORS_STAGE } from '../calculs/stages.js';
import { aujourdhui, ajouterJours, versFr } from '../calculs/dates.js';
import { h, remplacer, idUnique, annoncer, pluriel } from '../ui/dom.js';
import {
  champRecherche, boutonsNiveaux, segment, menuListe, confirmer, toast, message,
} from '../ui/composants.js';
import {
  valeursListe, vueActuelle, interventionsRecentes, gestesRecents, ajouterDansListe, titre, nomEtablissement,
} from './commun.js';
import { ficheDe, rubriquesRemplies, reglesOrDe } from '../donnees/carnets.js';
import { lienFiche } from './fiches.js';

function interventionVide() {
  return {
    id: null, nom: null, niveau: null, diagnostic: null, difficultes: null, resultat: null,
    traitementPer: null, traitementPost: null, gestes: [],
  };
}

function nouveauBrouillon() {
  const lieu = lireMeta('saisie') || {};
  return {
    id: null,
    date: aujourdhui(),
    etablissement: lieu.etablissement || null,
    service: lieu.service || null,
    encadreur: lieu.encadreur || null,
    urgence: null,
    typeIntervention: null,
    anesthesie: null,
    duree: null,
    interventions: [interventionVide()],
  };
}

/** Saisie en cours non enregistrée (gardée sur l'appareil si l'app est fermée en cours de route). */
function brouillonGarde() {
  const m = lireMeta('brouillon');
  return m && m.donnees ? m.donnees : null;
}

function brouillonVide(b) {
  return !b.interventions.some((i) => i.nom || i.niveau || i.diagnostic || i.difficultes || i.resultat
    || i.traitementPer || i.traitementPost || i.gestes.length);
}

export function afficher(conteneur, { params }) {
  const id = params[0] || null;
  const enModification = Boolean(id);
  let brouillon;
  let repris = false;
  if (enModification) {
    brouillon = brouillonDepuisOperation(id, etat);
    if (!brouillon) {
      titre('Opération introuvable');
      remplacer(conteneur, h('div', { class: 'carte' },
        h('h1', {}, 'Opération introuvable'),
        h('p', {}, "Elle a peut-être été supprimée."),
        h('a', { class: 'bouton', href: '#/journal' }, 'Retour au journal')));
      return {};
    }
  } else {
    const garde = brouillonGarde();
    if (garde && !brouillonVide(garde)) { brouillon = garde; repris = true; } else brouillon = nouveauBrouillon();
  }

  titre(enModification ? "Modifier l'opération" : 'Nouvelle opération');
  document.body.classList.add('mode-saisie');
  let modifie = false;
  let minuteur = null;

  /** Note une modification et garde la saisie en cours sur l'appareil (nouvelle opération seulement). */
  function changement() {
    modifie = true;
    if (enModification) return;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => {
      ecrire({ meta: [{ cle: 'brouillon', donnees: JSON.parse(JSON.stringify(brouillon)), le: new Date().toISOString() }] })
        .catch(() => { /* garder le brouillon est un plus, pas une obligation */ });
    }, 800);
  }

  const zoneMessages = h('div', { tabindex: '-1' });
  const zoneInterventions = h('div');
  const vue = vueActuelle();

  // ---------------------------------------------------------------- opération
  const champDate = h('input', {
    type: 'date', id: idUnique('date'), value: brouillon.date || '', max: '2999-12-31', required: true,
    oninput: () => { brouillon.date = champDate.value || null; majRaccourcis(); majStage(); changement(); },
  });
  // Stage de cette date (seulement si des stages sont saisis) : il se déduit de la date.
  const infoStage = h('p', { class: 'aide', 'aria-live': 'polite' });
  function majStage() {
    const stages = stagesDates(etat.stages);
    infoStage.hidden = !stages.length;
    if (!stages.length) return;
    const st = stageDe(brouillon.date, stages);
    infoStage.textContent = `Stage : ${st ? nomStage(st) : HORS_STAGE}`;
  }
  majStage();
  const raccourcis = [
    ['Aujourd’hui', () => aujourdhui()],
    ['Hier', () => ajouterJours(aujourdhui(), -1)],
  ].map(([libelle, valeur]) => h('button', {
    type: 'button', class: 'puce',
    onclick: () => { champDate.value = valeur(); brouillon.date = champDate.value; majRaccourcis(); majStage(); changement(); },
  }, libelle));
  function majRaccourcis() {
    raccourcis[0].setAttribute('aria-pressed', String(brouillon.date === aujourdhui()));
    raccourcis[1].setAttribute('aria-pressed', String(brouillon.date === ajouterJours(aujourdhui(), -1)));
  }
  majRaccourcis();

  const menusLieu = [
    ['etablissement', 'etablissements', 'Établissement'],
    ['service', 'services', 'Service'],
    ['encadreur', 'encadreurs', 'Chirurgien encadreur'],
  ].map(([champ, liste, etiquette]) => menuListe({
    etiquette,
    valeurs: () => valeursListe(liste),
    valeur: brouillon[champ],
    surChoix: (v) => { brouillon[champ] = v; majResumeLieu(); changement(); },
    surAjout: () => ajouterDansListe(liste),
    // Version 1.7 : « Hôpital A (Commune) » dans le menu des établissements.
    libelle: champ === 'etablissement' ? nomEtablissement : undefined,
  }));
  const zoneMenusLieu = h('div', {}, menusLieu.map((m) => m.element));
  const resumeLieu = h('p');
  const boutonLieu = h('button', {
    type: 'button', class: 'bouton-lien', 'aria-expanded': 'false',
    onclick: () => {
      zoneMenusLieu.hidden = !zoneMenusLieu.hidden;
      boutonLieu.setAttribute('aria-expanded', String(!zoneMenusLieu.hidden));
      boutonLieu.textContent = zoneMenusLieu.hidden ? 'Modifier' : 'Fermer';
    },
  }, 'Modifier');
  function majResumeLieu() {
    const morceaux = [nomEtablissement(brouillon.etablissement), brouillon.service, brouillon.encadreur].filter(Boolean);
    remplacer(resumeLieu, morceaux.length ? morceaux.join(' · ') : h('span', { class: 'discret' }, 'Établissement, service, encadreur : non renseignés'));
  }
  majResumeLieu();
  // Au premier usage (rien à reprendre), on ouvre directement les menus.
  const lieuConnu = brouillon.etablissement || brouillon.service || brouillon.encadreur;
  zoneMenusLieu.hidden = Boolean(lieuConnu);
  boutonLieu.hidden = !lieuConnu;
  boutonLieu.setAttribute('aria-expanded', String(!zoneMenusLieu.hidden));

  const urgence = segment({
    etiquette: 'Urgence ou programmée',
    options: valeursListe('urgences'),
    valeur: brouillon.urgence,
    surChoix: (v) => { brouillon.urgence = v; changement(); },
  });

  const carteOperation = h('section', { class: 'carte', 'aria-label': "L'opération" },
    h('div', { class: 'champ' },
      h('label', { for: champDate.id }, 'Date'),
      champDate,
      h('div', { class: 'raccourcis' }, raccourcis),
      infoStage),
    h('div', { class: 'champ' },
      h('div', { class: 'lieu-resume' },
        h('div', {}, h('span', { class: 'etiquette' }, 'Lieu et encadreur'), resumeLieu),
        boutonLieu),
      zoneMenusLieu),
    urgence.element);

  // ---------------------------------------------------------------- détails de l'opération
  const champDuree = h('input', {
    type: 'number', id: idUnique('duree'), inputMode: 'numeric', min: 0, max: 1440, step: 1,
    value: brouillon.duree ?? '',
    oninput: () => { brouillon.duree = champDuree.value === '' ? null : champDuree.value; changement(); },
  });
  const menuType = menuListe({
    etiquette: "Type d'intervention", valeurs: () => valeursListe('typesIntervention'), valeur: brouillon.typeIntervention,
    surChoix: (v) => { brouillon.typeIntervention = v; changement(); }, surAjout: () => ajouterDansListe('typesIntervention'),
  });
  const menuAnesthesie = menuListe({
    etiquette: "Type d'anesthésie", valeurs: () => valeursListe('anesthesies'), valeur: brouillon.anesthesie,
    surChoix: (v) => { brouillon.anesthesie = v; changement(); }, surAjout: () => ajouterDansListe('anesthesies'),
  });
  const detailsOperation = h('details', { class: 'repli', open: Boolean(brouillon.typeIntervention || brouillon.anesthesie || brouillon.duree) },
    h('summary', {}, "Plus de détails sur l'opération ", h('span', { class: 'facultatif' }, '(facultatif)')),
    h('div', { class: 'repli-contenu' },
      menuType.element,
      menuAnesthesie.element,
      h('div', { class: 'champ' },
        h('label', { for: champDuree.id }, 'Durée de l’opération (minutes)', h('span', { class: 'facultatif' }, ' (facultatif)')),
        champDuree,
        h('p', { class: 'aide' }, 'Une seule fois pour toute l’opération, même avec plusieurs interventions.'))));

  // ---------------------------------------------------------------- interventions
  function rendreInterventions() {
    remplacer(zoneInterventions, brouillon.interventions.map((itv, i) => blocIntervention(itv, i)));
  }

  function blocIntervention(itv, index) {
    const plusieurs = brouillon.interventions.length > 1;
    const recherche = champRecherche({
      etiquette: 'Nom de l’intervention',
      elements: () => vueActuelle().listes.interventions.map((e) => ({ valeur: e.valeur, sousTexte: e.specialite })),
      recents: () => interventionsRecentes(vueActuelle()),
      valeur: itv.nom,
      sousTexte: (v) => `Spécialité : ${specialiteDe(v, vueActuelle().index)}`,
      surChoix: (v) => { itv.nom = v; changement(); rendreRegles(); },
      surAjout: (texte) => ajouterDansListe('interventions', texte),
    });
    // Règles d'or de l'intervention choisie (écrites dans sa fiche) : un simple rappel, rien à valider.
    const zoneRegles = h('div', { 'aria-live': 'polite' });
    function rendreRegles() {
      const regles = reglesOrDe(itv.nom, vueActuelle().fiches);
      remplacer(zoneRegles, regles ? h('aside', { class: 'regles-or', 'aria-label': 'Règles d’or' },
        h('p', { class: 'regles-or-titre' }, '★ Règles d’or'),
        h('p', { class: 'regles-or-texte' }, regles),
        enModification && itv.id
          ? h('a', { class: 'bouton-lien', href: lienFiche(itv.nom, vueActuelle().fiches, id, { regles: '1' }) }, 'Modifier les règles d’or')
          : null) : null);
    }
    rendreRegles();
    const niveaux = boutonsNiveaux({
      etiquette: 'Niveau de participation',
      niveaux: NIVEAUX_PARTICIPATION,
      valeur: itv.niveau,
      surChoix: (v) => { itv.niveau = v; changement(); },
    });
    const idDiag = idUnique('diag');
    const diagnostic = h('input', {
      type: 'text', id: idDiag, value: itv.diagnostic || '', autocomplete: 'off',
      oninput: () => { itv.diagnostic = diagnostic.value; changement(); },
    });
    const idDiff = idUnique('diff');
    const idRes = idUnique('res');
    const difficultes = h('textarea', { id: idDiff, rows: 3, oninput: () => { itv.difficultes = difficultes.value; changement(); } });
    difficultes.value = itv.difficultes || '';
    const resultat = h('textarea', { id: idRes, rows: 3, oninput: () => { itv.resultat = resultat.value; changement(); } });
    resultat.value = itv.resultat || '';
    const idPer = idUnique('tper');
    const idPost = idUnique('tpost');
    const traitementPer = h('textarea', {
      id: idPer, rows: 2, class: 'texte-extensible', placeholder: 'Ex. antibioprophylaxie',
      oninput: () => { itv.traitementPer = traitementPer.value; changement(); },
    });
    traitementPer.value = itv.traitementPer || '';
    const traitementPost = h('textarea', {
      id: idPost, rows: 2, class: 'texte-extensible', placeholder: 'Ex. anticoagulation préventive',
      oninput: () => { itv.traitementPost = traitementPost.value; changement(); },
    });
    traitementPost.value = itv.traitementPost || '';

    const zoneGestes = h('div');
    const resumeGestes = h('span', { class: 'facultatif' });
    function rendreGestes() {
      remplacer(zoneGestes,
        itv.gestes.map((g, j) => blocGeste(itv, g, j, rendreGestes)),
        h('button', {
          type: 'button', class: 'bouton bouton-plein',
          onclick: () => {
            itv.gestes.push({ id: null, geste: null, niveau: itv.niveau, repetitions: null, maitrise: null, encadreur: null, commentaires: null });
            changement();
            rendreGestes();
            zoneGestes.querySelectorAll('.geste input[type="search"]')[itv.gestes.length - 1]?.focus();
          },
        }, '＋ Ajouter un geste'));
      resumeGestes.textContent = itv.gestes.length ? ` · ${itv.gestes.length}` : ' (facultatif)';
    }
    rendreGestes();

    return h('section', { class: 'carte bloc-intervention', 'aria-label': `Intervention ${index + 1}` },
      h('div', { class: 'bloc-intervention-titre' },
        h('h2', {}, plusieurs ? `Intervention ${index + 1}` : 'Intervention',
          itv.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('INT', itv.numero)}`) : null),
        plusieurs ? h('button', {
          type: 'button', class: 'bouton-lien danger',
          onclick: async () => {
            const ok = !(itv.nom || itv.niveau || itv.gestes.length)
              || await confirmer('Retirer cette intervention ?', `« ${itv.nom || 'Intervention sans nom'} » et ses gestes seront retirés de l’opération.`, { ok: 'Retirer', danger: true });
            if (!ok) return;
            brouillon.interventions.splice(index, 1);
            changement();
            rendreInterventions();
            annoncer('Intervention retirée');
          },
        }, 'Retirer') : null),
      recherche.element,
      zoneRegles,
      niveaux.element,
      h('div', { class: 'champ' },
        h('label', { for: idDiag }, 'Diagnostic ou indication', h('span', { class: 'facultatif' }, ' (facultatif)')),
        diagnostic,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)),
      h('details', { class: 'repli', open: Boolean(itv.difficultes || itv.resultat) },
        h('summary', {}, 'Difficultés et résultat ', h('span', { class: 'facultatif' }, '(facultatif)')),
        h('div', { class: 'repli-contenu' },
          h('div', { class: 'champ' }, h('label', { for: idDiff }, 'Difficultés rencontrées'), difficultes,
            h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)),
          h('div', { class: 'champ' }, h('label', { for: idRes }, 'Résultat et observations'), resultat,
            h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)))),
      h('details', { class: 'repli', open: Boolean(itv.traitementPer || itv.traitementPost) },
        h('summary', {}, 'Traitement particulier ', h('span', { class: 'facultatif' }, '(facultatif)')),
        h('div', { class: 'repli-contenu' },
          h('div', { class: 'champ' }, h('label', { for: idPer }, 'Traitement peropératoire'), traitementPer,
            h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)),
          h('div', { class: 'champ' }, h('label', { for: idPost }, 'Traitement postopératoire'), traitementPost,
            h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)))),
      h('details', { class: 'repli', open: itv.gestes.length > 0 },
        h('summary', {}, 'Gestes techniques', resumeGestes),
        h('div', { class: 'repli-contenu' }, zoneGestes)),
      enModification && itv.id ? carnetIntervention(itv) : null);
  }

  /** Fiche et notes d'une intervention déjà enregistrée : liens vers ces écrans. */
  function carnetIntervention(itv) {
    const vue = vueActuelle();
    const fiche = itv.nom ? ficheDe(itv.nom, vue.fiches) : null;
    const notes = vue.notes.filter((n) => n.interventionId === itv.id).length;
    // Une ligne partagée entre plusieurs interventions (version 1.6) compte sous chacune d'elles.
    const finances = [...etat.finances.values()].filter((f) => !f.supprimeLe && lieeA(f, itv.id)).length;
    return h('div', { class: 'carnet-intervention' },
      h('span', { class: 'etiquette' }, 'Fiche et notes'),
      h('div', { class: 'liens-carnet' },
        fiche
          ? h('a', { class: 'bouton-lien', href: lienFiche(itv.nom, vue.fiches, id) },
            `Fiche ${formaterNumero('FIC', fiche.numero)} (${rubriquesRemplies(fiche)}/14)`)
          : itv.nom ? h('a', { class: 'bouton-lien', href: lienFiche(itv.nom, vue.fiches, id) }, '＋ Créer la fiche') : null,
        notes ? h('a', { class: 'bouton-lien', href: `#/notes?${new URLSearchParams({ intervention: itv.id })}` }, pluriel(notes, 'note')) : null,
        h('a', { class: 'bouton-lien', href: `#/note?${new URLSearchParams({ intervention: itv.id })}` }, '＋ Ajouter une note'),
        itv.nom && !fiche?.reglesOr
          ? h('a', { class: 'bouton-lien', href: lienFiche(itv.nom, vue.fiches, id, { regles: '1' }) }, '＋ Ajouter une règle d’or')
          : null),
      // Finances (version 1.5) : la ligne reprend la date, l'encadreur et l'intervention, puis ramène ici.
      h('span', { class: 'etiquette etiquette-suite' }, 'Argent'),
      h('div', { class: 'liens-carnet' },
        finances ? h('a', { class: 'bouton-lien', href: `#/finances?${new URLSearchParams({ intervention: itv.id })}` }, pluriel(finances, 'ligne d’argent', 'lignes d’argent')) : null,
        [[SORTE_RECU, '＋ Argent reçu'], [SORTE_DEPENSE, '＋ Dépense'], [SORTE_PAYE_POUR_MOI, '＋ Payé pour moi']].map(([sorte, texte]) => h('a', {
          class: 'bouton-lien', href: `#/finance?${new URLSearchParams({ sorte, intervention: itv.id })}`,
        }, texte))));
  }

  function blocGeste(itv, g, j, rerendre) {
    const recherche = champRecherche({
      etiquette: 'Geste technique',
      elements: () => vueActuelle().listes.gestes.map((e) => ({ valeur: e.valeur })),
      recents: () => gestesRecents(vueActuelle()),
      valeur: g.geste,
      maxPuces: 4,
      surChoix: (v) => { g.geste = v; changement(); },
      surAjout: (texte) => ajouterDansListe('gestes', texte),
    });
    const idNiv = idUnique('gniv');
    const niveau = h('select', { id: idNiv, onchange: () => { g.niveau = niveau.value || null; changement(); } },
      h('option', { value: '' }, '— Choisir —'),
      NIVEAUX_PARTICIPATION.map((n) => h('option', { value: n, selected: n === g.niveau }, n)));
    const idRep = idUnique('grep');
    const repetitions = h('input', {
      type: 'number', id: idRep, inputMode: 'numeric', min: 1, max: 999, step: 1, value: g.repetitions ?? '', placeholder: '1',
      oninput: () => { g.repetitions = repetitions.value === '' ? null : repetitions.value; changement(); },
    });
    const maitrise = menuListe({
      etiquette: 'Niveau de maîtrise', valeurs: () => valeursListe('maitrises'), valeur: g.maitrise,
      surChoix: (v) => { g.maitrise = v; changement(); }, surAjout: () => ajouterDansListe('maitrises'),
    });
    const encadreur = menuListe({
      etiquette: 'Encadreur', valeurs: () => valeursListe('encadreurs'), valeur: g.encadreur,
      surChoix: (v) => { g.encadreur = v; changement(); }, surAjout: () => ajouterDansListe('encadreurs'),
    });
    const idCom = idUnique('gcom');
    const commentaires = h('textarea', { id: idCom, rows: 2, oninput: () => { g.commentaires = commentaires.value; changement(); } });
    commentaires.value = g.commentaires || '';
    return h('div', { class: 'geste', role: 'group', 'aria-label': `Geste ${j + 1}` },
      h('div', { class: 'bloc-intervention-titre' },
        h('h3', {}, `Geste ${j + 1}`, g.numero ? h('span', { class: 'facultatif' }, ` · ${formaterNumero('GES', g.numero)}`) : null),
        h('button', {
          type: 'button', class: 'bouton-lien danger',
          onclick: () => { itv.gestes.splice(j, 1); changement(); rerendre(); annoncer('Geste retiré'); },
        }, 'Retirer')),
      recherche.element,
      h('div', { class: 'ligne-champs' },
        h('div', { class: 'champ' }, h('label', { for: idNiv }, 'Niveau'), niveau),
        h('div', { class: 'champ' }, h('label', { for: idRep }, 'Répétitions'), repetitions)),
      maitrise.element,
      encadreur.element,
      h('div', { class: 'champ' },
        h('label', { for: idCom }, 'Commentaires', h('span', { class: 'facultatif' }, ' (facultatif)')),
        commentaires,
        h('p', { class: 'rappel' }, RAPPEL_CONFIDENTIALITE)));
  }

  // ---------------------------------------------------------------- enregistrement
  const boutonEnregistrer = h('button', { type: 'button', class: 'bouton bouton-principal', onclick: enregistrer }, 'Enregistrer');

  async function enregistrer() {
    const b = normaliserBrouillon(brouillon);
    const { erreurs, avertissements } = verifierBrouillon(b, vueActuelle(), aujourdhui());
    if (erreurs.length) {
      remplacer(zoneMessages, message('erreur', 'Il manque des informations :', erreurs));
      zoneMessages.scrollIntoView({ block: 'start' });
      zoneMessages.focus();
      return;
    }
    remplacer(zoneMessages);
    if (avertissements.length && !(await confirmer('Vérifie avant d’enregistrer', avertissements, { ok: 'Enregistrer quand même' }))) return;
    boutonEnregistrer.disabled = true;
    try {
      const res = preparerEnregistrement(b, etat);
      clearTimeout(minuteur);
      await ecrire({
        operations: res.operations,
        interventions: res.interventions,
        gestes: res.gestes,
        meta: [
          metaCompteurs(res.compteurs),
          { cle: 'saisie', etablissement: b.etablissement, service: b.service, encadreur: b.encadreur },
          ...(enModification ? [] : [{ cle: 'brouillon', donnees: null }]),
        ],
      });
      modifie = false;
      const nouveaux = res.interventions.filter((i) => !i.supprimeLe && !b.interventions.some((x) => x.id === i.id));
      toast(enModification
        ? 'Modifications enregistrées.'
        : `Opération enregistrée${nouveaux.length ? ` (${nouveaux.map((i) => formaterNumero('INT', i.numero)).join(', ')})` : ''}.`);
      location.hash = enModification ? '#/journal' : '#/';
    } catch (e) {
      console.error(e);
      remplacer(zoneMessages, message('erreur', "L'enregistrement a échoué.", [String(e.message || e), "Rien n'a été modifié. Réessaie."]));
      zoneMessages.focus();
    } finally {
      boutonEnregistrer.disabled = false;
    }
  }

  async function supprimer() {
    const n = brouillon.interventions.length;
    const ok = await confirmer('Supprimer cette opération ?', [
      `L'opération du ${versFr(brouillon.date)} et ${n > 1 ? `ses ${n} interventions` : 'son intervention'} seront supprimées, avec leurs gestes.`,
      'Leurs numéros ne seront jamais réutilisés.',
    ], { ok: 'Supprimer', danger: true });
    if (!ok) return;
    await ecrire(preparerSuppression(brouillon.id, etat));
    modifie = false;
    toast('Opération supprimée.');
    location.hash = '#/journal';
  }

  /** « Annuler » : abandonne la saisie (après confirmation) et revient en arrière. */
  async function annuler() {
    if (modifie) {
      const vide = brouillonVide(brouillon);
      const ok = vide || await confirmer(
        enModification ? 'Abandonner les modifications ?' : 'Abandonner cette saisie ?',
        enModification ? 'Les changements non enregistrés seront perdus.' : 'Ce que tu as saisi sera effacé.',
        { ok: 'Abandonner', annuler: 'Continuer la saisie', danger: true },
      );
      if (!ok) return;
    }
    clearTimeout(minuteur);
    if (!enModification) await ecrire({ meta: [{ cle: 'brouillon', donnees: null }] }).catch(() => {});
    modifie = false;
    location.hash = enModification ? '#/journal' : '#/';
  }

  // ---------------------------------------------------------------- assemblage
  const entete = [];
  if (repris) {
    entete.push(message('info', 'Ta saisie précédente a été reprise.', [],
      h('div', { class: 'boutons' }, h('button', {
        type: 'button', class: 'bouton',
        onclick: async () => {
          await ecrire({ meta: [{ cle: 'brouillon', donnees: null }] });
          modifie = false;
          window.dispatchEvent(new CustomEvent('surgilog:rafraichir'));
        },
      }, 'Effacer et recommencer'))));
  }

  rendreInterventions();
  remplacer(conteneur,
    h('h1', {}, enModification ? "Modifier l'opération" : 'Nouvelle opération'),
    zoneMessages,
    entete,
    carteOperation,
    zoneInterventions,
    h('button', {
      type: 'button', class: 'bouton bouton-plein',
      onclick: () => {
        brouillon.interventions.push(interventionVide());
        changement();
        rendreInterventions();
        const blocs = zoneInterventions.querySelectorAll('.bloc-intervention');
        blocs[blocs.length - 1]?.scrollIntoView({ block: 'start' });
        blocs[blocs.length - 1]?.querySelector('input[type="search"]')?.focus();
        annoncer('Intervention ajoutée');
      },
    }, '＋ Ajouter une intervention'),
    h('p', { class: 'aide' }, 'Pour une opération combinée : une intervention par geste opératoire principal.'),
    detailsOperation,
    enModification ? h('div', { class: 'boutons' },
      h('button', { type: 'button', class: 'bouton bouton-danger', onclick: supprimer }, 'Supprimer cette opération')) : null,
    h('div', { class: 'barre-actions' },
      h('button', { type: 'button', class: 'bouton', onclick: annuler }, 'Annuler'),
      boutonEnregistrer));

  return {
    nonEnregistre: () => modifie && enModification,
    async quitter() {
      if (!modifie) return true;
      if (!enModification) {
        // La saisie est gardée sur l'appareil : on peut partir sans rien perdre.
        clearTimeout(minuteur);
        if (!brouillonVide(brouillon)) {
          await ecrire({ meta: [{ cle: 'brouillon', donnees: JSON.parse(JSON.stringify(brouillon)), le: new Date().toISOString() }] }).catch(() => {});
          toast('Saisie gardée : tu la retrouveras dans « Nouvelle opération ».');
        }
        return true;
      }
      return confirmer('Abandonner les modifications ?', 'Les changements non enregistrés seront perdus.', { ok: 'Abandonner', danger: true });
    },
    detruire() {
      clearTimeout(minuteur);
      document.body.classList.remove('mode-saisie');
    },
  };
}
