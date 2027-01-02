import admin from 'firebase-admin';

if (!admin.apps.length) {
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
    ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
    : null;

  if (serviceAccount) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  } else {
    admin.initializeApp();
  }
}

const db = admin.firestore();

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const { code, packageId, studentId } = req.body || {};
    const cleanCode = String(code || '').trim().toUpperCase();

    if (!cleanCode || !packageId) {
      return res.status(400).json({ ok: false, error: 'يرجى إدخال كود التفعيل واختيار الباقة.' });
    }

    const ref = db.collection('activation_codes').doc(cleanCode);
    const snap = await ref.get();

    if (!snap.exists) {
      return res.status(404).json({ ok: false, error: 'كود التفعيل غير صحيح أو غير موجود.' });
    }

    const data = snap.data() || {};

    if (data.used) {
      return res.status(409).json({ ok: false, error: 'هذا الكود تم استخدامه مسبقاً.' });
    }

    if (data.packageId !== packageId) {
      return res.status(400).json({
        ok: false,
        error: 'هذا الكود مخصص لباقة مختلفة، يرجى اختيار الباقة المطابقة للكود.',
      });
    }

    // تعليم الكود كمستخدم فوراً لمنع إعادة استخدامه
    await ref.update({
      used: true,
      usedByStudentId: String(studentId || '').trim() || null,
      usedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return res.status(200).json({
      ok: true,
      packageId: data.packageId,
    });
  } catch (err) {
    console.error('verify error:', err);
    return res.status(500).json({
      ok: false,
      error: `خطأ في السيرفر: ${err.message || err}`,
    });
  }
}
