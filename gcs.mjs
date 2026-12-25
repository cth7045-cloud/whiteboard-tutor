// 비공개 Google Cloud Storage 스트리밍 클라이언트 (외부 의존성 없음, Node 18+).
// 환경 변수:
//   TUTOR_GCS_BUCKET      : 버킷 이름 (예: whiteboard-tutor-library)
//   TUTOR_GCS_KEY_B64     : 서비스 계정 JSON 키를 base64로 인코딩한 값 (렌더 권장)
//   TUTOR_GCS_KEY_FILE    : 로컬 서비스 계정 JSON 키 파일 경로 (선택)
//   TUTOR_GCS_PUBLIC_BASE : 공개 버킷 주소로 대신 읽을 때만 사용 (선택)
//   TUTOR_LOCAL_MANIFEST  : 로컬 시험 전용 매니페스트 JSON 경로 (평소엔 비워 둠)
import { createSign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

let cachedKey, tokenCache = { token: '', exp: 0 }, localMap;

function loadServiceKey() {
  if (cachedKey !== undefined) return cachedKey;
  try {
    if (process.env.TUTOR_GCS_KEY_B64) {
      cachedKey = JSON.parse(Buffer.from(process.env.TUTOR_GCS_KEY_B64.trim(), 'base64').toString('utf8'));
    } else if (process.env.TUTOR_GCS_KEY_FILE && existsSync(process.env.TUTOR_GCS_KEY_FILE)) {
      cachedKey = JSON.parse(readFileSync(process.env.TUTOR_GCS_KEY_FILE, 'utf8'));
    } else {
      cachedKey = null;
    }
  } catch (e) {
    console.warn('GCS 키 읽기 실패:', e.message);
    cachedKey = null;
  }
  return cachedKey;
}

export function gcsBucket() {
  return String(process.env.TUTOR_GCS_BUCKET || '').trim();
}

export function gcsPublicBase() {
  return String(process.env.TUTOR_GCS_PUBLIC_BASE || '').trim().replace(/\/+$/, '');
}

export function gcsConfigured() {
  return Boolean((gcsBucket() && loadServiceKey()) || gcsPublicBase());
}

// 로컬 검증 전용: TUTOR_LOCAL_MANIFEST가 지정된 경우에만 객체 키 → 로컬 파일 경로를 돌려준다
export function localObjectFile(objectPath) {
  if (!objectPath || !process.env.TUTOR_LOCAL_MANIFEST) return '';
  if (!localMap) {
    localMap = new Map();
    try {
      const list = JSON.parse(readFileSync(process.env.TUTOR_LOCAL_MANIFEST, 'utf8'));
      for (const item of Array.isArray(list) ? list : []) {
        if (item?.object && item?.local) localMap.set(String(item.object), String(item.local));
      }
    } catch {}
  }
  const f = localMap.get(String(objectPath)) || '';
  return f && existsSync(f) ? f : '';
}

const b64u = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

async function getAccessToken(scope = 'https://www.googleapis.com/auth/devstorage.read_only') {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache.token && tokenCache.exp > now + 180) return tokenCache.token;
  const key = loadServiceKey();
  if (!key?.client_email || !key?.private_key) throw new Error('GCS 서비스 계정 키가 설정되지 않았어요.');
  const head = b64u({ alg: 'RS256', typ: 'JWT' });
  const claim = b64u({
    iss: key.client_email,
    scope,
    aud: key.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  });
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
  const r = await fetch(key.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${head}.${claim}.${sig}`,
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new Error(`GCS 인증 실패 (${r.status})`);
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: now + Math.max(300, Number(j.expires_in) || 3600) };
  return tokenCache.token;
}

// Range 헤더를 그대로 전달해 대용량 PDF·MP3에서 필요한 바이트 구간만 빠르게 가져온다
export async function gcsFetch(objectPath, { method = 'GET', range = '', signal } = {}) {
  const bucket = gcsBucket();
  const key = loadServiceKey();
  const headers = {};
  if (range) headers.range = range;
  if (bucket && key) {
    const token = await getAccessToken();
    headers.authorization = `Bearer ${token}`;
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
    return fetch(url, { method, headers, signal });
  }
  const pub = gcsPublicBase();
  if (pub) {
    const enc = String(objectPath).split('/').map(encodeURIComponent).join('/');
    return fetch(`${pub}/${enc}`, { method, headers, signal });
  }
  throw new Error('도서관 클라우드 저장소가 아직 연결되지 않았어요.');
}
