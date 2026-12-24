/* Workuvision — Weiterleitung für Links aus Netlify-Identity-Mails.
   Einladungs-, Bestätigungs- und Passwort-Links zeigen auf die Startseite mit
   einem Token im Hash. Das Identity-Widget wird nur noch unter /admin/ geladen,
   deshalb reicht die Startseite solche Aufrufe unverändert dorthin weiter. */
(function () {
  'use strict';
  var h = location.hash || '';
  if (/^#(invite_token|confirmation_token|recovery_token|email_change_token)=/.test(h) ||
      /^#access_token=/.test(h)) {
    location.replace('/admin/' + h);
  }
})();
