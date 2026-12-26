/* Workuvision — Weiterleitung für Links aus Netlify-Identity-Mails.
   Einladungs-, Bestätigungs- und Passwort-Links zeigen auf die Startseite mit
   einem Token im Hash. Das Identity-Widget wird nur noch unter /admin/ geladen,
   deshalb reicht die Startseite solche Aufrufe unverändert dorthin weiter.
   Den Token vorher aus der Adresse nehmen: Hat jemand der Statistik zugestimmt,
   könnte Google Analytics die Adresse sonst noch vor dem Wechsel übertragen. */
(function () {
  'use strict';
  var h = location.hash || '';
  if (/^#(invite_token|confirmation_token|recovery_token|email_change_token)=/.test(h) ||
      /^#access_token=/.test(h)) {
    history.replaceState(null, '', location.pathname + location.search);
    location.replace('/admin/' + h);
  }
})();
