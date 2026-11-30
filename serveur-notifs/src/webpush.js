// Web Push sans dépendance, avec WebCrypto (fonctionne dans un Worker Cloudflare).
// Chiffrement du message : RFC 8291 (aes128gcm). Signature d'envoi : RFC 8292 (VAPID).

const enc = new TextEncoder();
export const b64u = (octets) => btoa(String.fromCharCode(...new Uint8Array(octets))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const deB64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4)), (c) => c.charCodeAt(0));
const concat = (...parts) => {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};

async function hkdf(sel, ikm, info, bits) {
  const cle = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel, info }, cle, bits));
}

/** Crée la paire de clés VAPID : { publicKey (base64url, 65 octets), jwk (privée) }. */
export async function nouvellesClesVapid() {
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  return {
    publicKey: b64u(await crypto.subtle.exportKey('raw', paire.publicKey)),
    jwk: await crypto.subtle.exportKey('jwk', paire.privateKey),
  };
}

/** Chiffre un message pour un abonnement (RFC 8291). */
export async function chiffrer(message, { p256dh, auth }) {
  const uaPublic = deB64u(p256dh);
  const secretAuth = deB64u(auth);
  const ephemere = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemere.publicKey));
  const cleUa = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secretEcdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: cleUa }, ephemere.privateKey, 256));
  const ikm = await hkdf(secretAuth, secretEcdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 256);
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(sel, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hkdf(sel, ikm, enc.encode('Content-Encoding: nonce\0'), 96);
  const cleAes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const clair = concat(enc.encode(message), new Uint8Array([2])); // 2 : dernier (et seul) enregistrement
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cleAes, clair));
  const entete = new Uint8Array(16 + 4 + 1 + asPublic.length);
  entete.set(sel, 0);
  new DataView(entete.buffer).setUint32(16, 4096);
  entete[20] = asPublic.length;
  entete.set(asPublic, 21);
  return concat(entete, chiffre);
}

/** Jeton VAPID (JWT ES256) pour l'origine du service de notifications. */
export async function jetonVapid(endpoint, sujet, jwk) {
  const entete = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const charge = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sujet })));
  const cle = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cle, enc.encode(`${entete}.${charge}`));
  return `${entete}.${charge}.${b64u(signature)}`;
}

/** Envoie une notification. Renvoie le code HTTP du service (201 = acceptée). */
export async function envoyer(abonnement, message, { publicKey, jwk, sujet, ttl = 24 * 3600 }, f = fetch) {
  const corps = await chiffrer(message, abonnement.keys);
  const jeton = await jetonVapid(abonnement.endpoint, sujet, jwk);
  const rep = await f(abonnement.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${jeton}, k=${publicKey}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'high',
    },
    body: corps,
  });
  return rep.status;
}
