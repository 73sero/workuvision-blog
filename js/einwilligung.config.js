// Einstellungen für das Einwilligungs-Modul (js/einwilligung.js). Diese Datei gehört der Website.
// Die Mess-ID wird vor der Veröffentlichung eingetragen.
// Mit der Musterkennung bricht tools/build.py ab: So darf die Seite nicht veröffentlicht werden.
window.EINWILLIGUNG = {
  version: 1,                       // Textversion; Erhöhen fragt alle neu
  ga4: 'G-L6T1JT404E',              // Mess-ID von Google Analytics 4
  ads: '',                          // bleibt leer: Diese Seite wirbt nicht, die Kategorie Marketing entfällt
  conversions: { anfrage: '', telefon: '' },
  danke: {},                        // kein Formular mit Danke-Seite; newsletter-bestaetigt.html zählt als Seitenaufruf
  links: { datenschutz: '/datenschutz.html', impressum: '/impressum.html' },
  texte: {                          // Du-Form wie auf der ganzen Seite
    text: 'Wir setzen Google Analytics nur mit deiner Zustimmung ein. Du kannst deine Wahl jederzeit unter „Cookie-Einstellungen“ ändern.',
    notwendig: 'Speichert deine Wahl auf diesem Gerät.'
  }
};
