// Exam Pass checkout: one PayPal payment of EUR 2.99 for seven days of Pro.
//
// The order is created here, on the server, from the constants in
// lib/exam-pass.js, so the browser cannot change the price or point the pass
// at another account. The buyer must be signed in before paying: the pass is
// granted to that account, identified by the custom_id the server writes into
// the order and reads back from the capture.
//
//   POST { action: 'create' }                 -> { order_id }
//   POST { action: 'capture', order_id }      -> { ok, expiresAt, ... }
//
// Capture is idempotent twice over: PayPal-Request-Id makes a retried
// capture return the original capture instead of charging again, and
// grantExamPass records the capture id so the webhook seeing the same
// payment later cannot extend the pass a second time.

import { adminEnabled, getAdmin } from '../lib/admin.js';
import { EXAM_PASS, buildOrderPayload, extractCapture, grantExamPass } from '../lib/exam-pass.js';
import {
  PAYPAL_API,
  bearerToken,
  getPayPalAccessToken,
  paypalConfigured,
  verifyFirebaseToken
} from '../lib/paypal-server.js';

function send(res, status, body) {
  return res.status(status).json(body);
}

async function paypalFetch(accessToken, path, options) {
  const response = await fetch(PAYPAL_API + path, Object.assign({}, options, {
    headers: Object.assign({
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json'
    }, (options && options.headers) || {})
  }));
  const data = await response.json().catch(function () { return {}; });
  return { ok: response.ok, status: response.status, data: data };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });

  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body || '{}'); } catch (error) { body = {}; }
  }
  const action = String(body.action || '').trim();

  // No login, no pass: an unlinked payment could never be granted safely.
  const identity = await verifyFirebaseToken(bearerToken(req));
  if (!identity) {
    return send(res, 401, {
      error: 'Sign in first so the Exam Pass is linked to your account.',
      code: 'login_required'
    });
  }
  if (!paypalConfigured() || !adminEnabled()) {
    return send(res, 503, {
      error: 'Exam Pass checkout is not configured yet. Please try again later.',
      code: 'billing_not_configured'
    });
  }

  let accessToken;
  try {
    accessToken = await getPayPalAccessToken();
  } catch (error) {
    console.error('PayPal auth error:', error && error.message);
    return send(res, 502, { error: 'We could not reach PayPal. Please retry in a minute.', code: 'paypal_unreachable' });
  }
  if (!accessToken) {
    return send(res, 503, { error: 'Exam Pass checkout is not configured yet.', code: 'billing_not_configured' });
  }

  if (action === 'create') {
    const created = await paypalFetch(accessToken, '/v2/checkout/orders', {
      method: 'POST',
      body: JSON.stringify(buildOrderPayload(identity.uid))
    });
    if (!created.ok || !created.data.id) {
      console.error('PayPal order creation failed:', created.status);
      return send(res, 502, { error: 'PayPal could not start the checkout. Please retry.', code: 'order_failed' });
    }
    return send(res, 200, {
      ok: true,
      order_id: created.data.id,
      price: EXAM_PASS.price,
      currency: EXAM_PASS.currency,
      days: EXAM_PASS.days
    });
  }

  if (action === 'capture') {
    const orderId = String(body.order_id || body.orderId || '').trim();
    if (!orderId || !/^[A-Z0-9]{10,32}$/i.test(orderId)) {
      return send(res, 400, { error: 'A valid PayPal order id is required.', code: 'bad_order' });
    }
    const captured = await paypalFetch(
      accessToken,
      '/v2/checkout/orders/' + encodeURIComponent(orderId) + '/capture',
      {
        method: 'POST',
        // Retrying the same capture returns the original result instead of
        // charging the buyer twice.
        headers: { 'PayPal-Request-Id': 'exam-pass-' + orderId },
        body: '{}'
      }
    );
    if (!captured.ok) {
      console.error('PayPal capture failed:', captured.status, captured.data && captured.data.name);
      return send(res, 402, {
        error: 'PayPal did not complete the payment. If you were charged, email support@studytools.pro with your receipt and we will activate the pass today.',
        code: 'capture_failed'
      });
    }
    const capture = extractCapture(captured.data);
    if (!capture) {
      return send(res, 402, { error: 'PayPal has not confirmed the payment yet. Reload in a moment.', code: 'capture_pending' });
    }
    const admin = getAdmin();
    if (!admin) {
      return send(res, 503, {
        error: 'Payment confirmed by PayPal, but activation is unavailable right now. Email support@studytools.pro with your receipt and we will switch it on today.',
        code: 'billing_not_configured'
      });
    }
    const payerEmail = String(
      (captured.data.payer && captured.data.payer.email_address) || ''
    ).toLowerCase();
    const result = await grantExamPass({
      db: admin.db,
      capture: capture,
      uid: identity.uid,
      email: identity.email || payerEmail,
      payerEmail: payerEmail,
      source: 'paypal-exam-pass'
    });
    if (!result.ok) {
      console.error('Exam Pass grant refused:', result.reason);
      return send(res, 402, {
        error: 'The payment did not match the Exam Pass, so nothing was activated. If you were charged, email support@studytools.pro and we will sort it out.',
        code: result.reason
      });
    }
    return send(res, 200, {
      ok: true,
      status: result.alreadyGranted ? 'already_activated' : 'active',
      plan: 'premium',
      sku: EXAM_PASS.sku,
      price: EXAM_PASS.price,
      currency: EXAM_PASS.currency,
      capture_id: capture.id,
      expiresAt: result.expiresAt
    });
  }

  return send(res, 400, { error: 'Unknown action.', code: 'bad_action' });
}
