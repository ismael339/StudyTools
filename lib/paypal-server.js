// Shared server-side PayPal + Firebase identity helpers for checkout
// endpoints. api/subscription.js predates this module and keeps its own
// copies; new endpoints (api/exam-pass.js) import from here so the credential
// handling exists once.

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'studytools-b60e9';
// Public Firebase web API key (same value shipped in js/firebase-config.js);
// it identifies the project, it is not a secret.
const WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyDx4StAzPExYbQU_9yJ04R7HO2JX1_sq6w';
const VERIFY_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + WEB_API_KEY;

export const PAYPAL_API = process.env.PAYPAL_ENV === 'sandbox'
  ? 'https://api-m.sandbox.paypal.com'
  : 'https://api-m.paypal.com';

// The secret was added in Vercel under a name chosen when the panel was
// filled in, so several spellings are accepted. Whitespace from copy-paste
// is stripped because PayPal rejects the pair otherwise.
function clean(value) {
  return String(value || '').replace(/\s+/g, '').trim();
}

function paypalSecret() {
  return process.env.PAYPAL_CLIENT_SECRET
    || process.env.PAYPAL_SECRET
    || process.env.PAYPAL_API_SECRET
    || process.env.PAYPAL_API_SECRET_KEY
    || '';
}

export function paypalConfigured() {
  return Boolean(clean(process.env.PAYPAL_CLIENT_ID) && clean(paypalSecret()));
}

export function bearerToken(req) {
  const header = (req.headers && req.headers.authorization) || '';
  if (header.indexOf('Bearer ') === 0 || header.indexOf('bearer ') === 0) {
    return header.slice(7);
  }
  return null;
}

// Verifies a Firebase ID token with Google and returns { uid, email }.
export async function verifyFirebaseToken(token) {
  if (!token) return null;
  try {
    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: token })
    });
    if (!response.ok) return null;
    const data = await response.json();
    const user = (data.users && data.users[0]) || null;
    const uid = user && user.localId;
    return uid ? { uid, email: user.email || '' } : null;
  } catch (error) {
    return null;
  }
}

let paypalToken = null;
let paypalTokenExpiry = 0;

export async function getPayPalAccessToken() {
  const clientId = clean(process.env.PAYPAL_CLIENT_ID);
  const secret = clean(paypalSecret());
  if (!clientId || !secret) return null;
  if (paypalToken && Date.now() < paypalTokenExpiry) return paypalToken;
  const response = await fetch(PAYPAL_API + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64')
    },
    body: 'grant_type=client_credentials'
  });
  if (!response.ok) throw new Error('PayPal credentials rejected (' + response.status + ')');
  const data = await response.json();
  paypalToken = data.access_token;
  paypalTokenExpiry = Date.now() + Math.max(300, Number(data.expires_in || 300) - 60) * 1000;
  return paypalToken;
}

export { PROJECT_ID };
