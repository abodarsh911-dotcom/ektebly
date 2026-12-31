import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from '../lib/firebase';
import {
  AdminApiConfig,
  DEFAULT_PRICING_SETTINGS,
  PaymentSettings,
  PricingSettings,
  ResearchOrder,
  ResearchSection,
  SystemAlert,
  UserProfile,
} from '../types';
import { getMembersForOrderItem } from '../data/curriculum';

export function makeSafeId(prefix = 'ord'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function compressImageToDataUrlSafe(
  file: File,
  maxWidth = 960,
  quality = 0.72
): Promise<{ dataUrl: string; blob: Blob; mimeType: string }> {
  const fallbackMime = file.type || 'image/jpeg';

  // Method 1: URL.createObjectURL + Canvas (الأضمن على متصفحات الموبايل)
  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('ObjectURL load failed'));
      image.src = objectUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');

    ctx.drawImage(img, 0, 0, width, height);
    const compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Blob conversion failed'))),
        'image/jpeg',
        quality
      );
    });

    return { dataUrl: compressedDataUrl, blob, mimeType: 'image/jpeg' };
  } catch {
    // Fall through to Method 2
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }

  // Method 2: file.arrayBuffer() -> Base64 DataURL
  try {
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    const dataUrl = `data:${fallbackMime};base64,${base64}`;
    return { dataUrl, blob: file, mimeType: fallbackMime };
  } catch {
    // Fall through to Method 3
  }

  // Method 3: Classic FileReader fallback
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
    reader.readAsDataURL(file);
  });

  return { dataUrl: rawDataUrl, blob: file, mimeType: fallbackMime };
}

export async function ensureUserProfile(profile: {
  uid: string;
  fullName: string;
  email?: string;
  phone?: string;
  authProvider: 'google' | 'phone';
}): Promise<UserProfile> {
  const path = `users/${profile.uid}`;
  try {
    const userRef = doc(db, 'users', profile.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const payload: Record<string, unknown> = {
      uid: profile.uid,
      fullName: profile.fullName.slice(0, 120) || 'طالب جديد',
      authProvider: profile.authProvider,
      ordersCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (profile.email) payload.email = profile.email.slice(0, 180);
    if (profile.phone) payload.phone = profile.phone.slice(0, 20);
    await setDoc(userRef, payload);
    return {
      uid: profile.uid,
      fullName: String(payload.fullName),
      email: profile.email,
      phone: profile.phone,
      authProvider: profile.authProvider,
      ordersCount: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const ADMIN_PHONE_EMAILS = [
  '01157258971@phone.ektebly.app',
  '01151505979@phone.ektebly.app',
];

export async function checkIsAdmin(uid: string, email?: string | null, emailVerified?: boolean): Promise<boolean> {
  if (emailVerified && email === 'abodarsh911@gmail.com') {
    return true;
  }
  if (email && ADMIN_PHONE_EMAILS.includes(email)) {
    return true;
  }
  const path = `admins/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchPaymentSettings(): Promise<PaymentSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'payment'));
    if (snap.exists()) {
      const data = snap.data();
      return {
        vodafoneCash: String(data.vodafoneCash || ''),
        instapay: String(data.instapay || ''),
        updatedAt: data.updatedAt,
      };
    }
  } catch {
    // Gracefully return empty config before admin sets payment numbers
  }
  return {
    vodafoneCash: '01278587614',
    instapay: '01278587614',
  };
}

export async function savePaymentSettings(vodafoneCash: string, instapay: string): Promise<void> {
  const path = 'settings/payment';
  try {
    await setDoc(doc(db, 'settings', 'payment'), {
      vodafoneCash: vodafoneCash.trim().slice(0, 30),
      instapay: instapay.trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function sanitizePriceValue(value: unknown, fallback: number, min = 1, max = 20000): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

export async function fetchPricingSettings(): Promise<PricingSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'pricing'));
    if (snap.exists()) {
      const data = snap.data();
      const singlePrice = sanitizePriceValue(data.singlePrice, DEFAULT_PRICING_SETTINGS.singlePrice, 1, 10000);
      const singleOldPrice = sanitizePriceValue(
        data.singleOldPrice,
        Math.max(singlePrice, DEFAULT_PRICING_SETTINGS.singleOldPrice),
        singlePrice,
        20000
      );
      const bundle4Price = sanitizePriceValue(data.bundle4Price, DEFAULT_PRICING_SETTINGS.bundle4Price, 1, 10000);
      const bundle4OldPrice = sanitizePriceValue(
        data.bundle4OldPrice,
        Math.max(bundle4Price, DEFAULT_PRICING_SETTINGS.bundle4OldPrice),
        bundle4Price,
        20000
      );
      return {
        singlePrice,
        singleOldPrice,
        bundle4Price,
        bundle4OldPrice,
        updatedAt: data.updatedAt,
      };
    }
  } catch {
    // Gracefully fall back to defaults if doc doesn't exist or before sign-in
  }
  return { ...DEFAULT_PRICING_SETTINGS };
}

export async function savePricingSettings(pricing: PricingSettings): Promise<PricingSettings> {
  const path = 'settings/pricing';
  const singlePrice = sanitizePriceValue(pricing.singlePrice, DEFAULT_PRICING_SETTINGS.singlePrice, 1, 10000);
  const singleOldPrice = sanitizePriceValue(pricing.singleOldPrice, singlePrice, singlePrice, 20000);
  const bundle4Price = sanitizePriceValue(pricing.bundle4Price, DEFAULT_PRICING_SETTINGS.bundle4Price, 1, 10000);
  const bundle4OldPrice = sanitizePriceValue(pricing.bundle4OldPrice, bundle4Price, bundle4Price, 20000);
  const normalized: PricingSettings = {
    singlePrice,
    singleOldPrice,
    bundle4Price,
    bundle4OldPrice,
  };
  try {
    await setDoc(doc(db, 'settings', 'pricing'), {
      ...normalized,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAdminApiConfig(): Promise<AdminApiConfig> {
  const path = 'admin_config/api';
  try {
    const snap = await getDoc(doc(db, 'admin_config', 'api'));
    if (snap.exists()) {
      return snap.data() as AdminApiConfig;
    }
    return { keyTier: 'server_default', apiKey: '', modelName: 'gemini-3.5-flash-lite' };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdminApiConfig(config: {
  apiKey: string;
  keyTier: 'free' | 'paid' | 'server_default';
  modelName?: string;
}): Promise<void> {
  const path = 'admin_config/api';
  try {
    await setDoc(doc(db, 'admin_config', 'api'), {
      apiKey: config.apiKey.trim().slice(0, 300),
      keyTier: config.keyTier,
      modelName: (config.modelName || 'gemini-3.5-flash-lite').trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadReceiptImage(
  orderId: string,
  ownerId: string,
  file: File
): Promise<{ receiptRef: string; compressedDataUrl: string }> {
  const { dataUrl, blob, mimeType } = await compressImageToDataUrlSafe(file, 960, 0.72);

  // Attempt Firebase Storage upload first
  try {
    const storagePath = `receipts/${ownerId}/${orderId}.jpg`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, blob, { contentType: mimeType });
    const url = await getDownloadURL(storageRef);
    return { receiptRef: url, compressedDataUrl: dataUrl };
  } catch {
    // Graceful fallback: store compressed receipt safely inside order attachment subcollection
    const attachPath = `orders/${orderId}/attachments/receipt`;
    try {
      await setDoc(doc(db, 'orders', orderId, 'attachments', 'receipt'), {
        orderId,
        ownerId,
        kind: 'receipt_image',
        mimeType,
        dataUrl,
        fileName: file.name.slice(0, 160),
        createdAt: serverTimestamp(),
      });
      return { receiptRef: `subcollection:${orderId}/receipt`, compressedDataUrl: dataUrl };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, attachPath);
    }
  }
}

export async function fetchOrderReceiptUrl(order: ResearchOrder): Promise<string | null> {
  if (!order.receiptRef) return null;
  if (order.receiptRef.startsWith('http://') || order.receiptRef.startsWith('https://')) {
    return order.receiptRef;
  }
  const attachPath = `orders/${order.id}/attachments/receipt`;
  try {
    const snap = await getDoc(doc(db, 'orders', order.id, 'attachments', 'receipt'));
    if (snap.exists()) {
      return String(snap.data().dataUrl || '');
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, attachPath);
  }
}

export async function createResearchOrder(
  orderData: Omit<ResearchOrder, 'id' | 'status' | 'hasGenerationAlert' | 'createdAt' | 'updatedAt'>,
  receiptFile: File
): Promise<string> {
  const orderId = makeSafeId('ord');
  const orderPath = `orders/${orderId}`;
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('يرجى تسجيل الدخول أولاً.');

  const cleanedOrder: Record<string, unknown> = {
    id: orderId,
    ownerId: uid,
    studentName: orderData.studentName.trim().slice(0, 120),
    packageType: orderData.packageType,
    priceEgp: orderData.priceEgp,
    originalPriceEgp: orderData.originalPriceEgp,
    educationSystem: orderData.educationSystem,
    schoolName: orderData.schoolName.trim().slice(0, 160),
    educationalAdmin: orderData.educationalAdmin.trim().slice(0, 160),
    paymentMethod: orderData.paymentMethod,
    senderPhone: orderData.senderPhone.trim().slice(0, 20),
    receiptRef: 'pending_upload',
    status: 'pending_review',
    hasGenerationAlert: false,
    subjectsCount: orderData.subjectsCount,
    primaryTitle: orderData.primaryTitle.trim().slice(0, 240),
    primarySubject: orderData.primarySubject.trim().slice(0, 120),
    primaryLanguage: orderData.primaryLanguage,
    items: orderData.items.slice(0, 4),
    members: orderData.members.slice(0, 5),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (orderData.studentContact) cleanedOrder.studentContact = orderData.studentContact.slice(0, 180);
  if (orderData.teacherName) cleanedOrder.teacherName = orderData.teacherName.trim().slice(0, 120);
  if (orderData.groupName) cleanedOrder.groupName = orderData.groupName.trim().slice(0, 120);
  if (orderData.startDate) cleanedOrder.startDate = orderData.startDate.slice(0, 30);
  if (orderData.dueDate) cleanedOrder.dueDate = orderData.dueDate.slice(0, 30);

  // Create order first so receipt attachment Master Gate check sees parent order owner
  try {
    await setDoc(doc(db, 'orders', orderId), cleanedOrder);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, orderPath);
  }

  // Upload receipt image to Storage or orders/{orderId}/attachments/receipt
  let receiptRef = '';
  try {
    const uploaded = await uploadReceiptImage(orderId, uid, receiptFile);
    receiptRef = uploaded.receiptRef;
  } catch (uploadError) {
    // Delete the orphaned order immediately so no order exists without a receipt!
    try {
      await deleteDoc(doc(db, 'orders', orderId));
    } catch {
      // Ignore cleanup failure
    }
    throw uploadError;
  }

  try {
    await updateDoc(doc(db, 'orders', orderId), {
      receiptRef,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal; fallback checks subcollection automatically
  }

  // Increment ordersCount on user profile safely
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    const cur = snap.exists() ? Number(snap.data().ordersCount || 0) : 0;
    await updateDoc(userRef, { ordersCount: cur + 1, updatedAt: serverTimestamp() });
  } catch {
    // Non-fatal counter update
  }

  return orderId;
}

export async function fetchMyOrders(uid: string): Promise<ResearchOrder[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as ResearchOrder), id: d.id }));
  } catch (error) {
    // Fallback without orderBy if composite index isn't built yet
    try {
      const qFallback = query(collection(db, path), where('ownerId', '==', uid), limit(40));
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => ({ ...(d.data() as ResearchOrder), id: d.id }))
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
    throw error;
  }
}

export async function fetchAllOrdersForAdmin(): Promise<ResearchOrder[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(2000)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as ResearchOrder), id: d.id }));
  } catch (error) {
    // Fallback if orderBy fails for any reason
    try {
      const qFallback = query(collection(db, path), limit(2000));
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => ({ ...(d.data() as ResearchOrder), id: d.id }))
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
    throw error;
  }
}

export async function fetchAllUsersForAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const q = query(collection(db, path), limit(150));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserProfile)
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchSystemAlertsForAdmin(): Promise<SystemAlert[]> {
  const path = 'system_alerts';
  try {
    const q = query(collection(db, path), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as SystemAlert), id: d.id }))
      .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function logSystemAlert(
  orderId: string,
  subject: string,
  code: string,
  message: string
): Promise<void> {
  const alertId = makeSafeId('alt');
  const path = `system_alerts/${alertId}`;
  try {
    await setDoc(doc(db, 'system_alerts', alertId), {
      orderId: orderId.slice(0, 128),
      subject: subject.slice(0, 160),
      code: code.slice(0, 60),
      message: message.slice(0, 600),
      resolved: false,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveSystemAlert(alertId: string): Promise<void> {
  const path = `system_alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'system_alerts', alertId), { resolved: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderAndSubcollections(orderId: string): Promise<void> {
  // 1. Delete receipt attachment if stored in subcollection
  try {
    await deleteDoc(doc(db, 'orders', orderId, 'attachments', 'receipt'));
  } catch {
    // Ignore if attachment doesn't exist or is stored in Firebase Storage
  }

  // 2. Delete any generated research sections
  try {
    const sectionsSnap = await getDocs(collection(db, 'orders', orderId, 'research'));
    for (const secDoc of sectionsSnap.docs) {
      await deleteDoc(secDoc.ref);
    }
  } catch {
    // Ignore if no research sections exist
  }

  // 3. Delete the order document itself
  const orderPath = `orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'orders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, orderPath);
  }
}

export async function updateOrderAdminStatus(
  orderId: string,
  updates: {
    status?: ResearchOrder['status'];
    hasGenerationAlert?: boolean;
    customPdfUrl?: string;
    adminNote?: string;
  }
): Promise<void> {
  // Auto-delete rejected orders to save Firestore storage and read quota
  if (updates.status === 'rejected') {
    await deleteOrderAndSubcollections(orderId);
    return;
  }

  const path = `orders/${orderId}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.hasGenerationAlert !== undefined) payload.hasGenerationAlert = updates.hasGenerationAlert;
    if (updates.customPdfUrl !== undefined) payload.customPdfUrl = updates.customPdfUrl.slice(0, 800);
    if (updates.adminNote !== undefined) payload.adminNote = updates.adminNote.slice(0, 500);
    await updateDoc(doc(db, 'orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchOrderResearchSections(orderId: string): Promise<ResearchSection[]> {
  const path = `orders/${orderId}/research`;
  try {
    const q = query(collection(db, 'orders', orderId, 'research'), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as ResearchSection), id: d.id }))
      .sort((a, b) =>
        a.subjectIndex === b.subjectIndex
          ? a.sectionIndex - b.sectionIndex
          : a.subjectIndex - b.subjectIndex
      );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface LiveSectionStatus {
  subjectIndex: number;
  subjectLabel: string;
  sectionIndex: number;
  title: string;
  state: 'pending' | 'streaming' | 'saving' | 'done' | 'error';
  wordCount: number;
  targetWords: number;
  modelUsed?: string;
}

export interface LiveGenerationProgress {
  orderId: string;
  orderTitle: string;
  phase: 'blueprint' | 'generating' | 'saving' | 'done' | 'error';
  currentSubjectLabel: string;
  completedSections: number;
  totalSections: number;
  totalWords: number;
  targetTotalWords: number;
  percent: number;
  liveSnippet: string;
  message: string;
  startedAtMs: number;
  activeModel?: string;
  sections: LiveSectionStatus[];
}

interface SseStreamResult {
  ok: boolean;
  section?: {
    sectionIndex: number;
    title: string;
    content: string;
    language: string;
    wordCount: number;
    modelUsed?: string;
  };
  alertCode?: string;
  alertMessage?: string;
}

async function consumeSectionStream(
  payload: Record<string, unknown>,
  callbacks: {
    onStart?: (meta: { model: string; title: string }) => void;
    onDelta?: (sectionWords: number, snippet: string) => void;
    onFallback?: (info: { from: string; to: string; reason: string }) => void;
  }
): Promise<SseStreamResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  try {
    const response = await fetch('/api/research/generate-section-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok || !response.body) {
      return {
        ok: false,
        alertCode: `HTTP_${response.status}`,
        alertMessage: `تعذر الاتصال بخدمة التوليد (${response.status}).`,
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let finalResult: SseStreamResult | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(dataLine) as Record<string, unknown>;
        } catch {
          continue;
        }

        if (eventName === 'start') {
          callbacks.onStart?.({
            model: String(parsed.model || ''),
            title: String(parsed.title || ''),
          });
        } else if (eventName === 'fallback') {
          accumulated = '';
          callbacks.onFallback?.({
            from: String(parsed.from || ''),
            to: String(parsed.to || ''),
            reason: String(parsed.reason || ''),
          });
        } else if (eventName === 'delta') {
          const chunk = String(parsed.text || '');
          accumulated += chunk;
          const tail = accumulated.replace(/\s+/g, ' ').trim().slice(-150);
          callbacks.onDelta?.(Number(parsed.sectionWords || 0), tail);
        } else if (eventName === 'done') {
          finalResult = {
            ok: true,
            section: parsed.section as SseStreamResult['section'],
          };
        } else if (eventName === 'error') {
          finalResult = {
            ok: false,
            alertCode: String(parsed.alertCode || 'GENERATION_FAILED'),
            alertMessage: String(parsed.alertMessage || 'تعذر إكمال توليد البحث حالياً.'),
          };
        }
      }
    }

    return (
      finalResult || {
        ok: false,
        alertCode: 'STREAM_INTERRUPTED',
        alertMessage: 'انقطع الاتصال أثناء استقبال محتوى القسم، يمكنك الضغط على إعادة التوليد للاستكمال.',
      }
    );
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      alertCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      alertMessage: isAbort
        ? 'تجاوز توليد القسم المدة المتوقعة (90 ثانية). يمكنك إعادة المحاولة للاستكمال.'
        : 'تعذر الاتصال بالخادم أثناء التوليد.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runAutomatedResearchGeneration(
  order: ResearchOrder,
  apiConfig: AdminApiConfig,
  onProgress?: (progress: LiveGenerationProgress) => void
): Promise<{ ok: boolean; alertMessage?: string; totalWords?: number }> {
  // استمارة الجلسة الثانية لا تحتاج توليد بالذكاء الاصطناعي — تفعيل التحميل مباشرة
  if (order.packageType === 'session2') {
    await updateOrderAdminStatus(order.id, { status: 'completed', hasGenerationAlert: false });
    return { ok: true, totalWords: 0 };
  }

  const items = order.items || [];
  const startedAtMs = Date.now();
  const preferredModel =
    apiConfig.modelName && apiConfig.modelName.trim() !== 'gemini-helium'
      ? apiConfig.modelName.trim()
      : apiConfig.keyTier === 'paid' && apiConfig.modelName?.trim()
        ? apiConfig.modelName.trim()
        : 'gemini-3.5-flash-lite';

  // Always keep student-visible status as 'preparing' while generating
  await updateOrderAdminStatus(order.id, { status: 'preparing', hasGenerationAlert: false });

  // Build full live section tracker from server blueprint
  const sectionStatuses: LiveSectionStatus[] = [];
  const subjectSectionCounts: number[] = [];
  for (let sIdx = 0; sIdx < items.length; sIdx++) {
    const item = items[sIdx];
    const itemMembers = getMembersForOrderItem(order.members, item);
    let bpSections: Array<{ index: number; title: string; targetWords: number }> = [];
    try {
      const bpRes = await fetch('/api/research/blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: item.language, members: itemMembers }),
      });
      const bpData = (await bpRes.json()) as {
        ok: boolean;
        sections?: Array<{ index: number; title: string; targetWords: number }>;
      };
      bpSections = bpData.sections || [];
    } catch {
      bpSections = [];
    }

    const secCount = bpSections.length > 0 ? bpSections.length : itemMembers.length + 5;
    subjectSectionCounts.push(secCount);

    for (let secIdx = 0; secIdx < secCount; secIdx++) {
      const meta = bpSections[secIdx];
      sectionStatuses.push({
        subjectIndex: sIdx,
        subjectLabel: item.subjectLabel,
        sectionIndex: secIdx,
        title: meta?.title || `المحور ${secIdx + 1}`,
        state: 'pending',
        wordCount: 0,
        targetWords: meta?.targetWords || 750,
      });
    }
  }

  const totalSections = sectionStatuses.length || items.length * 8;
  const targetTotalWords = sectionStatuses.reduce((sum, s) => sum + s.targetWords, 0);

  // Load any already-saved sections so retries seamlessly resume!
  const existingMap = new Map<string, ResearchSection>();
  try {
    const existingList = await fetchOrderResearchSections(order.id);
    for (const sec of existingList) {
      if (sec.content && sec.content.length >= 120) {
        existingMap.set(`subj_${sec.subjectIndex}_sec_${sec.sectionIndex}`, sec);
      }
    }
  } catch {
    // Non-fatal; proceed generating fresh sections
  }

  for (const st of sectionStatuses) {
    const key = `subj_${st.subjectIndex}_sec_${st.sectionIndex}`;
    const existing = existingMap.get(key);
    if (existing) {
      st.state = 'done';
      st.wordCount = existing.wordCount || 0;
    }
  }

  const emit = (
    phase: LiveGenerationProgress['phase'],
    currentSubjectLabel: string,
    message: string,
    liveSnippet: string,
    activeModel?: string
  ) => {
    const completedSections = sectionStatuses.filter((s) => s.state === 'done').length;
    const totalWords = sectionStatuses.reduce((sum, s) => sum + s.wordCount, 0);
    const ratio = targetTotalWords > 0 ? Math.min(1, totalWords / targetTotalWords) : completedSections / Math.max(1, totalSections);
    const percent = phase === 'done' ? 100 : Math.max(2, Math.min(99, Math.round(ratio * 100)));

    onProgress?.({
      orderId: order.id,
      orderTitle: order.primaryTitle,
      phase,
      currentSubjectLabel,
      completedSections,
      totalSections,
      totalWords,
      targetTotalWords,
      percent,
      liveSnippet,
      message,
      startedAtMs,
      activeModel,
      sections: sectionStatuses.map((s) => ({ ...s })),
    });
  };

  emit('blueprint', items[0]?.subjectLabel || '', 'تم تجهيز خطة البحث وبدء التوليد المباشر...', '', preferredModel);

  try {
    for (let sIdx = 0; sIdx < items.length; sIdx++) {
      const item = items[sIdx];
      const secCount = subjectSectionCounts[sIdx] || 8;

      for (let secIdx = 0; secIdx < secCount; secIdx++) {
        const statusItem = sectionStatuses.find(
          (s) => s.subjectIndex === sIdx && s.sectionIndex === secIdx
        );
        const sectionDocId = `subj_${sIdx}_sec_${secIdx}`;

        // Skip already-saved sections for seamless instant resume
        if (existingMap.has(sectionDocId) && statusItem?.state === 'done') {
          continue;
        }

        if (statusItem) {
          statusItem.state = 'streaming';
          statusItem.wordCount = 0;
        }

        emit(
          'generating',
          item.subjectLabel,
          `جاري كتابة: ${item.subjectLabel} — المحور ${secIdx + 1} من ${secCount}`,
          '',
          preferredModel
        );

        let lastUiUpdate = 0;
        let currentModel = preferredModel;
        const itemMembers = getMembersForOrderItem(order.members, item);
        const result = await consumeSectionStream(
          {
            overrideApiKey: apiConfig.keyTier === 'server_default' ? '' : (apiConfig.apiKey || ''),
            modelName: preferredModel,
            subjectLabel: item.subjectLabel,
            researchTitle: item.researchTitle,
            mainQuestion: item.mainQuestion,
            schoolName: order.schoolName,
            educationSystem: order.educationSystem,
            language: item.language,
            sectionIndex: secIdx,
            members: itemMembers,
          },
          {
            onStart: ({ model, title }) => {
              if (model) currentModel = model;
              if (statusItem && title) statusItem.title = title;
              emit(
                'generating',
                item.subjectLabel,
                `جاري كتابة: ${item.subjectLabel} — ${title || `المحور ${secIdx + 1}`}`,
                '',
                currentModel
              );
            },
            onFallback: ({ reason, to }) => {
              if (to) currentModel = to;
              emit('generating', item.subjectLabel, reason, '', currentModel);
            },
            onDelta: (sectionWords, snippet) => {
              if (statusItem) statusItem.wordCount = sectionWords;
              const now = Date.now();
              if (now - lastUiUpdate > 140) {
                lastUiUpdate = now;
                emit(
                  'generating',
                  item.subjectLabel,
                  `جاري كتابة: ${item.subjectLabel} — المحور ${secIdx + 1} من ${secCount}`,
                  snippet,
                  currentModel
                );
              }
            },
          }
        );

        if (!result.ok || !result.section) {
          if (statusItem) statusItem.state = 'error';
          const code = result.alertCode || 'GENERATION_FAILED';
          const msg = result.alertMessage || 'تعذر إكمال توليد البحث حالياً.';
          await logSystemAlert(order.id, item.subjectLabel, code, msg);
          await updateOrderAdminStatus(order.id, { status: 'preparing', hasGenerationAlert: true });
          emit('error', item.subjectLabel, msg, '', currentModel);
          return { ok: false, alertMessage: msg };
        }

        // Persist EACH section immediately so progress is never lost!
        if (statusItem) {
          statusItem.state = 'saving';
          statusItem.wordCount = result.section.wordCount;
          statusItem.modelUsed = result.section.modelUsed;
        }
        emit(
          'saving',
          item.subjectLabel,
          `جاري حفظ المحور ${secIdx + 1} في السحابة (${result.section.wordCount} كلمة)...`,
          '',
          result.section.modelUsed || preferredModel
        );

        await setDoc(doc(db, 'orders', order.id, 'research', sectionDocId), {
          orderId: order.id,
          ownerId: order.ownerId,
          subjectIndex: sIdx,
          sectionIndex: result.section.sectionIndex,
          title: result.section.title.slice(0, 240),
          content: result.section.content.slice(0, 60000),
          language: result.section.language,
          wordCount: result.section.wordCount,
          createdAt: serverTimestamp(),
        });

        if (statusItem) statusItem.state = 'done';
        emit(
          'generating',
          item.subjectLabel,
          `تم حفظ المحور ${secIdx + 1} من ${secCount} بنجاح`,
          '',
          result.section.modelUsed || preferredModel
        );
      }
    }

    await updateOrderAdminStatus(order.id, { status: 'completed', hasGenerationAlert: false });
    const finalWords = sectionStatuses.reduce((sum, s) => sum + s.wordCount, 0);
    emit(
      'done',
      items[items.length - 1]?.subjectLabel || '',
      `اكتمل إعداد البحث بنجاح (${finalWords.toLocaleString('ar-EG')} كلمة) وأصبح جاهزاً للتحميل PDF.`,
      '',
      preferredModel
    );
    return { ok: true, totalWords: finalWords };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'خطأ غير متوقع أثناء التوليد.';
    await logSystemAlert(order.id, order.primarySubject, 'GENERATION_EXCEPTION', msg);
    await updateOrderAdminStatus(order.id, { status: 'preparing', hasGenerationAlert: true });
    emit('error', order.primarySubject, msg, '', preferredModel);
    return { ok: false, alertMessage: msg };
  }
}

export async function uploadCustomPdfForOrder(
  order: ResearchOrder,
  file: File
): Promise<string> {
  if (file.type !== 'application/pdf') {
    throw new Error('يُسمح برفع ملفات بصيغة PDF فقط.');
  }
  const storagePath = `completed_pdfs/${order.id}/${Date.now()}.pdf`;
  const storageRef = ref(storage, storagePath);
  await uploadBytes(storageRef, file, { contentType: 'application/pdf' });
  const url = await getDownloadURL(storageRef);
  await updateOrderAdminStatus(order.id, {
    status: 'completed',
    customPdfUrl: url,
    hasGenerationAlert: false,
  });
  return url;
}

export function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const d = new Date(val).getTime();
    return Number.isNaN(d) ? 0 : d;
  }
  return 0;
}

export function formatArabicDate(val: unknown): string {
  const ms = getTimeMs(val);
  if (!ms) return '—';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

// Keep unused addDoc reference clean? Remove unused import later if TypeScript warns.
export { addDoc };
