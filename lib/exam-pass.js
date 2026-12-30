// Exam Pass: one payment, seven days of Pro, no subscription to cancel.
//
// The price, currency and sku live here and only here. The browser never
// sends an amount: api/exam-pass.js creates the PayPal order from these
// constants, and a capture is only honoured when PayPal reports back exactly
// this amount in this currency for a custom_id naming the buyer's account.
//
// Granting is idempotent by capture id. The checkout endpoint and the PayPal
// webhook can both see the same capture (that is normal), and a retry must
// never extend the pass twice, so the first grant records the capture in
// exam_pass_captures/{captureId} inside the same transaction that writes the
// entitlement, and every later sighting returns the original expiry.

export const EXAM_PASS = {
  sku: 'pass-7d',
  price: '2.99',
  currency: 'EUR',
  days: 7
};

const DAY_MS = 86400000;

// custom_id travels with the PayPal order and comes back on the capture, in
// both the API response and the webhook. It is how a payment is tied to the
// StudyTools account that started the checkout.
export function customIdFor(uid) {
  return EXAM_PASS.sku + ':' + String(uid || '').trim();
}

export function parseCustomId(customId) {
  const value = String(customId || '').trim();
  const at = value.indexOf(':');
  if (at < 0) return null;
  const sku = value.slice(0, at).toLowerCase();
  const uid = value.slice(at + 1).trim();
  if (sku !== EXAM_PASS.sku || !uid) return null;
  return { sku, uid };
}

// The order body sent to PayPal. Built server-side so a tampered browser
// cannot change the amount, the currency or whose account gets the pass.
export function buildOrderPayload(uid) {
  return {
    intent: 'CAPTURE',
    purchase_units: [{
      reference_id: EXAM_PASS.sku,
      custom_id: customIdFor(uid),
      description: 'StudyTools Exam Pass - 7 days of Pro, one payment, no renewal',
      amount: { currency_code: EXAM_PASS.currency, value: EXAM_PASS.price }
    }],
    application_context: {
      brand_name: 'StudyTools',
      shipping_preference: 'NO_SHIPPING',
      user_action: 'PAY_NOW'
    }
  };
}

// Pull the capture out of a PayPal order response. Returns null when the
// order has not actually been captured yet.
export function extractCapture(order) {
  const units = (order && order.purchase_units) || [];
  for (const unit of units) {
    const captures = (unit.payments && unit.payments.captures) || [];
    for (const capture of captures) {
      if (capture && capture.id) {
        return Object.assign({}, capture, {
          custom_id: capture.custom_id || unit.custom_id || ''
        });
      }
    }
  }
  return null;
}

/**
 * Decides whether a PayPal capture may grant the pass. Pure and total:
 * anything unexpected is a refusal with a reason, never a grant.
 * expectedUid is the signed-in buyer (checkout) or null (webhook, where the
 * uid is read from the custom_id the server itself wrote at order creation).
 */
export function validateCapture(capture, expectedUid) {
  if (!capture || !capture.id) return { ok: false, reason: 'no_capture' };
  if (String(capture.status || '').toUpperCase() !== 'COMPLETED') {
    return { ok: false, reason: 'capture_not_completed' };
  }
  const amount = capture.amount || {};
  if (String(amount.currency_code || '').toUpperCase() !== EXAM_PASS.currency) {
    return { ok: false, reason: 'wrong_currency' };
  }
  if (Number(amount.value) !== Number(EXAM_PASS.price)) {
    return { ok: false, reason: 'wrong_amount' };
  }
  const parsed = parseCustomId(capture.custom_id);
  if (!parsed) return { ok: false, reason: 'not_a_pass' };
  if (expectedUid && parsed.uid !== String(expectedUid)) {
    return { ok: false, reason: 'account_mismatch' };
  }
  return { ok: true, uid: parsed.uid, captureId: String(capture.id) };
}

function expiryFrom(previousUntil, now) {
  // A pass bought during an active subscription must never shorten access:
  // the later of the existing end and seven days from now wins.
  const previous = previousUntil ? Date.parse(previousUntil) : NaN;
  const fresh = now + EXAM_PASS.days * DAY_MS;
  return Number.isNaN(previous) ? fresh : Math.max(previous, fresh);
}

/**
 * Grants the pass for a validated capture. db is a Firestore-like handle
 * (collection/doc/get/set, runTransaction when available) so tests can pass
 * a fake. Returns { ok, alreadyGranted, expiresAt } or { ok:false, reason }.
 */
export async function grantExamPass(params) {
  const db = params.db;
  const now = Number(params.now) || Date.now();
  const check = validateCapture(params.capture, params.uid || null);
  if (!check.ok) return { ok: false, reason: check.reason };
  const uid = check.uid;
  const email = String(params.email || '').trim().toLowerCase();

  const captureRef = db.collection('exam_pass_captures').doc(check.captureId);
  const userRef = db.collection('users').doc(uid);
  const emailRef = email && email !== uid ? db.collection('users').doc(email) : null;

  async function apply(tx) {
    const get = tx ? (ref) => tx.get(ref) : (ref) => ref.get();
    const set = tx
      ? (ref, data) => tx.set(ref, data, { merge: true })
      : (ref, data) => ref.set(data, { merge: true });

    const seen = await get(captureRef);
    if (seen.exists) {
      const data = seen.data() || {};
      return { ok: true, alreadyGranted: true, expiresAt: data.expiresAt || null };
    }
    const snapshot = await get(userRef);
    const previous = snapshot.exists ? (snapshot.data() || {}) : {};
    const expiresAt = new Date(expiryFrom(previous.premiumUntil, now)).toISOString();
    const fields = {
      plan: 'premium',
      sku: EXAM_PASS.sku,
      planSource: params.source || 'paypal-exam-pass',
      planSince: previous.planSince || new Date(now).toISOString(),
      premiumUntil: expiresAt,
      lastCaptureId: check.captureId,
      subscriptionStatus: 'COMPLETED',
      entitlementUpdatedAt: new Date(now).toISOString()
    };
    if (params.payerEmail) fields.paypalPayerEmail = String(params.payerEmail).toLowerCase();
    await set(userRef, fields);
    if (emailRef) await set(emailRef, fields);
    await set(captureRef, {
      uid: uid,
      email: email || null,
      sku: EXAM_PASS.sku,
      amount: EXAM_PASS.price,
      currency: EXAM_PASS.currency,
      source: params.source || 'paypal-exam-pass',
      grantedAt: new Date(now).toISOString(),
      expiresAt: expiresAt
    });
    return { ok: true, alreadyGranted: false, expiresAt: expiresAt };
  }

  if (db && typeof db.runTransaction === 'function') {
    return db.runTransaction(apply);
  }
  return apply(null);
}
