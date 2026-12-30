// Account deletion (Google Play requires in-app deletion plus a web URL:
// /delete-account.html). Called only from api/entitlement.js after the
// caller's Firebase ID token has been verified and they confirmed with
// { confirm: 'DELETE' } plus client-side reauthentication.
//
// What goes: the Firebase Auth user and every Firestore document that holds
// the person's study data or contact details. What stays, anonymised:
// purchase records (subscriptions, exam_pass_captures) with uid/email nulled,
// because payment/tax records must be retained even after an account is
// deleted; they can no longer be linked back to the person from our side.

import { getAdmin } from './admin.js';

async function deleteDoc(db, collection, id, summary, key) {
  if (!id) return;
  const ref = db.collection(collection).doc(String(id));
  const snapshot = await ref.get();
  if (!snapshot.exists) return;
  // recursiveDelete also clears subcollections (saved work under users/{uid}).
  if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(ref);
  else await ref.delete();
  summary[key] += 1;
}

async function deleteQuery(db, snapshot, summary, key) {
  const docs = snapshot.docs || [];
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  }
  summary[key] += docs.length;
}

async function anonymizeQuery(db, snapshot, summary, key) {
  const docs = snapshot.docs || [];
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    docs.slice(i, i + 400).forEach((doc) => batch.update(doc.ref, {
      uid: null,
      email: null,
      anonymizedAt: new Date().toISOString()
    }));
    await batch.commit();
  }
  summary[key] += docs.length;
}

export async function deleteAccount({ uid, email } = {}) {
  const accountUid = String(uid || '').trim();
  const accountEmail = String(email || '').trim().toLowerCase();
  if (!accountUid) throw new Error('deleteAccount requires a uid');

  const ctx = getAdmin();
  if (!ctx) throw new Error('Firebase admin is not configured');
  const { db, admin } = ctx;

  const summary = {
    userDocs: 0,
    entitlementDocs: 0,
    coachProfiles: 0,
    plans: 0,
    usageDocs: 0,
    coachEvents: 0,
    emailDocs: 0,
    anonymizedPurchases: 0,
    authUser: 0
  };

  // Profile/entitlement copies: uid-keyed, plus the legacy email-keyed mirror.
  await deleteDoc(db, 'users', accountUid, summary, 'userDocs');
  if (accountEmail && accountEmail !== accountUid) {
    await deleteDoc(db, 'users', accountEmail, summary, 'userDocs');
  }
  await deleteDoc(db, 'entitlements', accountUid, summary, 'entitlementDocs');
  await deleteDoc(db, 'coach_profiles', accountUid, summary, 'coachProfiles');
  await deleteDoc(db, 'plans', accountUid, summary, 'plans');

  // Daily usage docs are keyed usage/{uid}_{YYYYMMDD}: range-scan by id.
  const documentId = admin.firestore.FieldPath.documentId();
  const usage = await db.collection('usage')
    .where(documentId, '>=', accountUid + '_')
    .where(documentId, '<', accountUid + '_\uf8ff')
    .get();
  await deleteQuery(db, usage, summary, 'usageDocs');

  const coachEvents = await db.collection('coach_events').where('uid', '==', accountUid).get();
  await deleteQuery(db, coachEvents, summary, 'coachEvents');

  if (accountEmail) {
    await deleteDoc(db, 'emails', accountEmail, summary, 'emailDocs');
    await deleteDoc(db, 'email_drip', accountEmail, summary, 'emailDocs');
    const tokens = await db.collection('email_tokens').where('email', '==', accountEmail).get();
    await deleteQuery(db, tokens, summary, 'emailDocs');
  }

  // Purchase records: keep for legal/tax retention, strip the identity.
  const subscriptions = await db.collection('subscriptions').where('uid', '==', accountUid).get();
  await anonymizeQuery(db, subscriptions, summary, 'anonymizedPurchases');
  const captures = await db.collection('exam_pass_captures').where('uid', '==', accountUid).get();
  await anonymizeQuery(db, captures, summary, 'anonymizedPurchases');

  // Last: the login itself. If it is already gone, deletion still succeeded.
  try {
    await admin.auth().deleteUser(accountUid);
    summary.authUser = 1;
  } catch (error) {
    if (!error || error.code !== 'auth/user-not-found') throw error;
  }

  return summary;
}
