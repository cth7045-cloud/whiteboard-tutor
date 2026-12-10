// 화이트보드 튜터 서비스 워커 (크롬·삼성 인터넷 전체화면 앱 설치 지원)
// 수업 내용이나 AI 응답이 오래된 캐시에 묶이지 않도록 항상 네트워크를 우선합니다.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/config.js') return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => new Response(
        '<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>화이트보드 튜터</title><body style="font:16px/1.6 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#fbfaf7;color:#1f2a44;text-align:center;padding:24px">' +
        '<div><h2 style="margin:0 0 8px">인터넷 연결이 잠시 끊겼어요</h2><p style="margin:0 0 16px;color:#64748b">와이파이나 데이터를 확인한 뒤 다시 열어 주세요.</p>' +
        '<button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:10px;background:#c96442;color:#fff;font:inherit">다시 시도</button></div></body></html>',
        { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
      ))
    );
  }
});
