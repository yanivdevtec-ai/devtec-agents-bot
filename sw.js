// Devtec app service worker: installable app + push alerts.
// Push messages arrive EMPTY (no payload); the phone then asks n8n which message to show (workflow "דבטק – אפליקציה: מחסן, מחיר, מבצע, הודעות והתראות").
var API2 = 'https://yanivsofir.app.n8n.cloud/webhook/devtec-app-api';
self.addEventListener('install', function(e){ self.skipWaiting(); });
self.addEventListener('activate', function(e){ e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function(){});
self.addEventListener('push', function(e){
  e.waitUntil(
    self.registration.pushManager.getSubscription().then(function(sub){
      return fetch(API2, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'push_latest', endpoint: sub ? sub.endpoint : '' }) })
        .then(function(r){ return r.json(); });
    }).catch(function(){ return {}; }).then(function(j){
      if (Array.isArray(j)) j = j[0] || {};
      var title = (j && j.title) || 'דבטק';
      var body = (j && j.body) || 'יש הודעה חדשה באפליקציה';
      return self.registration.showNotification(title, { body: body, icon: 'icon-192-v2.png', badge: 'icon-192-v2.png', dir: 'rtl', lang: 'he', tag: (j && j.id) || 'devtec', renotify: true, data: { id: (j && j.id) || '' } });
    })
  );
});
self.addEventListener('notificationclick', function(e){
  e.notification.close();
  var url = self.registration.scope + '#msgs';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(list){
    for (var i = 0; i < list.length; i++) { var c = list[i]; if (c.url.indexOf(self.registration.scope) === 0) { c.postMessage({ open: 'msgs' }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
