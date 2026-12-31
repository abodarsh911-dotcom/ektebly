import React, { useState, useEffect } from 'react';
import {
  FileUp,
  Lock,
  Unlock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Download,
  Phone,
  Clock,
  FileText,
} from 'lucide-react';
import { collection, addDoc, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { generateAndDownloadSession2Pdf } from '../utils/pdfGenerator';
import type { ResearchOrder, ResearchOrderItem } from '../types';

interface Session2PageProps {
  currentUser?: {
    uid: string;
    fullName?: string;
    phone?: string;
  } | null;
}

interface ExtractedData {
  researchTitle?: string;
  mainQuestion?: string;
  subjectLabel?: string;
  language?: 'ar' | 'en';
  schoolName?: string;
  educationalAdmin?: string;
  teacherName?: string;
  groupName?: string;
  members?: Array<{ name: string; subQuestion: string }>;
}

const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;
const STORAGE_KEY = 'ektebly_last_session2_order_id';

export default function Session2Page({ currentUser }: Session2PageProps) {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifiedOrderId, setVerifiedOrderId] = useState<string | null>(null);
  const [extractedData, setExtractedData] = useState<ExtractedData | null>(null);

  const [senderPhone, setSenderPhone] = useState(currentUser?.phone || '');
  const [submitting, setSubmitting] = useState(false);

  const [activeOrderId, setActiveOrderId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [orderStatus, setOrderStatus] = useState<'pending_review' | 'completed' | 'rejected' | null>(null);
  const [savedOrderData, setSavedOrderData] = useState<any>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState('');

  // متابعة حالة الطلب لحظياً من Firestore عشان القفل يتفتح أول ما الأدمن يوافق
  useEffect(() => {
    if (!activeOrderId) return;
    const unsub = onSnapshot(doc(db, 'orders', activeOrderId), (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      setOrderStatus(data.status || 'pending_review');
      setSavedOrderData({ id: snap.id, ...data });
    });
    return () => unsub();
  }, [activeOrderId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    setExtractedData(null);
    setVerifiedOrderId(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      setErrorMsg('يرجى اختيار ملف بصيغة PDF فقط.');
      return;
    }
    if (file.size > 18 * 1024 * 1024) {
      setErrorMsg('حجم الملف كبير جداً (الحد الأقصى 18 ميجابايت).');
      return;
    }
    setPdfFile(file);
  };

  const fileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleAnalyzePdf = async () => {
    if (!pdfFile) {
      setErrorMsg('يرجى رفع ملف PDF الخاص بالبحث أولاً.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const pdfBase64 = await fileToBase64(pdfFile);
      const res = await fetch('/api/research/analyze-pdf-session2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pdfBase64 }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'هذا الملف غير صالح أو غير صادر من منصتنا.');
        return;
      }
      setVerifiedOrderId(json.verifiedOrderId);
      setExtractedData(json.data || {});
    } catch {
      setErrorMsg('تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmitOrder = async () => {
    const cleanPhone = senderPhone.replace(/\s+/g, '');
    if (!EGYPT_PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg('يرجى إدخال رقم هاتف مصري صحيح يبدأ بـ 01.');
      return;
    }
    if (!extractedData) {
      setErrorMsg('يرجى تحليل ملف البحث أولاً.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const docRef = await addDoc(collection(db, 'orders'), {
        packageType: 'session2',
        priceEgp: 5,
        status: 'pending_review',
        senderPhone: cleanPhone,
        userId: currentUser?.uid || `guest_${cleanPhone}`,
        userName: currentUser?.fullName || extractedData.members?.[0]?.name || 'طالب',
        sourceOrderId: verifiedOrderId,
        primaryTitle: extractedData.researchTitle || 'استمارة الجلسة الثانية',
        primarySubject: extractedData.subjectLabel || 'مشروع بحثي',
        primaryLanguage: extractedData.language || 'ar',
        schoolName: extractedData.schoolName || '',
        educationalAdmin: extractedData.educationalAdmin || '',
        teacherName: extractedData.teacherName || '',
        groupName: extractedData.groupName || '',
        mainQuestion: extractedData.mainQuestion || '',
        members: Array.isArray(extractedData.members) && extractedData.members.length > 0
          ? extractedData.members
          : [{ name: 'طالب 1', subQuestion: '' }],
        createdAt: serverTimestamp(),
      });

      setActiveOrderId(docRef.id);
      setOrderStatus('pending_review');
      try {
        localStorage.setItem(STORAGE_KEY, docRef.id);
      } catch {
        // ignore storage errors
      }
    } catch {
      setErrorMsg('حدث خطأ أثناء تسجيل الطلب، يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadSession2 = async () => {
    if (!savedOrderData || orderStatus !== 'completed') return;
    setDownloading(true);
    setErrorMsg('');
    try {
      const orderPayload: ResearchOrder = {
        id: savedOrderData.id,
        primaryTitle: savedOrderData.primaryTitle || '',
        primarySubject: savedOrderData.primarySubject || '',
        primaryLanguage: savedOrderData.primaryLanguage || 'ar',
        schoolName: savedOrderData.schoolName || '',
        educationalAdmin: savedOrderData.educationalAdmin || '',
        teacherName: savedOrderData.teacherName || '',
        groupName: savedOrderData.groupName || '',
        members: savedOrderData.members || [],
      } as ResearchOrder;

      const itemPayload: ResearchOrderItem = {
        subjectId: 'session2',
        subjectLabel: savedOrderData.primarySubject || '',
        language: savedOrderData.primaryLanguage || 'ar',
        researchTitle: savedOrderData.primaryTitle || '',
        mainQuestion: savedOrderData.mainQuestion || '',
      };

      await generateAndDownloadSession2Pdf(orderPayload, itemPayload, (cur, total, label) => {
        setDownloadProgress(`${label} (${cur}/${total})`);
      });
    } catch {
      setErrorMsg('تعذر تجهيز ملف PDF حالياً، يرجى المحاولة مرة أخرى.');
    } finally {
      setDownloading(false);
      setDownloadProgress('');
    }
  };

  const handleResetNewOrder = () => {
    setActiveOrderId(null);
    setOrderStatus(null);
    setSavedOrderData(null);
    setPdfFile(null);
    setExtractedData(null);
    setVerifiedOrderId(null);
    setErrorMsg('');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-2xl mx-auto bg-white rounded-2xl shadow-sm border border-slate-200 p-6 md:p-8">
        <div className="text-center mb-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold mb-3">
            <FileText className="w-3.5 h-3.5" />
            البكالوريا المصرية — الجلسة الثانية
          </span>
          <h1 className="text-2xl font-bold text-slate-900">استمارة الجلسة الثانية (5 جنيه)</h1>
          <p className="text-sm text-slate-600 mt-2">
            ارفع ملف PDF الخاص ببحثك الصادر من منصتنا فقط، وسنقوم بتجهيز استمارة الجلسة الثانية (الجماعي + الفردي لكل طالب) تلقائياً.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-start gap-2">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* الحالة 1: يوجد طلب مسجل بالفعل (مقفول أو مفتوح) */}
        {activeOrderId && (
          <div className="space-y-4">
            {orderStatus === 'completed' ? (
              <div className="p-5 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
                <Unlock className="w-10 h-10 text-emerald-600 mx-auto" />
                <h2 className="text-lg font-bold text-emerald-900">تم تأكيد الدفع وفتح استمارة الجلسة الثانية!</h2>
                <p className="text-sm text-emerald-700">
                  يمكنك الآن تحميل ملف PDF الجلسة الثانية (ورقة العمل الجماعي + 3 ورقات فردية لكل طالب) بالخط العربي الأزرق.
                </p>
                <button
                  onClick={handleDownloadSession2}
                  disabled={downloading}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition disabled:opacity-60"
                >
                  {downloading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {downloadProgress || 'جاري تجهيز الملف...'}
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      تحميل استمارة الجلسة الثانية PDF
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-center space-y-3">
                <Lock className="w-10 h-10 text-amber-600 mx-auto" />
                <h2 className="text-lg font-bold text-amber-900">الاستمارة جاهزة — مقفولة 🔒</h2>
                <p className="text-sm text-amber-800 leading-relaxed">
                  لن يتم تحميل استمارة الجلسة الثانية إلا بعد تحويل مبلغ <strong>5 جنيه</strong> وتأكيده من الإدارة.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-amber-200 text-xs font-semibold text-amber-700">
                  <Clock className="w-4 h-4 animate-pulse" />
                  جاري مراجعة طلبك من الإدارة... (رقم الطلب: {activeOrderId.slice(0, 8)})
                </div>
                <p className="text-xs font-medium text-amber-900 bg-amber-100/70 border border-amber-200 rounded-lg px-3 py-2">
                  تنويه: يتم تنفيذ وتجهيز البحث خلال مدة تتراوح من <strong>ساعة إلى 24 ساعة</strong> بعد تأكيد التحويل.
                </p>
              </div>
            )}

            <button
              onClick={handleResetNewOrder}
              className="w-full py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition"
            >
              إنشاء طلب جلسة ثانية لبحث آخر
            </button>
          </div>
        )}

        {/* الحالة 2: رفع PDF وتحليله */}
        {!activeOrderId && !extractedData && (
          <div className="space-y-4">
            <label className="block border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-8 text-center cursor-pointer transition bg-slate-50/60">
              <FileUp className="w-9 h-9 text-blue-600 mx-auto mb-2" />
              <div className="text-sm font-bold text-slate-800">
                {pdfFile ? pdfFile.name : 'اضغط لاختيار ملف PDF الخاص ببحثك'}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                يُقبل فقط البحث الذي تم إعداده من خلال منصتنا
              </div>
              <input
                type="file"
                accept="application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <button
              onClick={handleAnalyzePdf}
              disabled={!pdfFile || analyzing}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري التحقق من الملف واستخراج البيانات...
                </>
              ) : (
                'فحص الملف وتجهيز الجلسة الثانية'
              )}
            </button>
          </div>
        )}

        {/* الحالة 3: تم التحقق — إدخال رقم الهاتف فقط لإرسال الطلب */}
        {!activeOrderId && extractedData && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-900">
                <div className="font-bold">تم التحقق من البحث بنجاح!</div>
                <div className="text-xs text-emerald-700 mt-1">
                  العنوان: {extractedData.researchTitle || '—'} | عدد الطلاب: {extractedData.members?.length || 0}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Lock className="w-4 h-4 text-amber-600" />
                لن يتم تحميل الاستمارة إلا بعد تأكيد التحويل (5 جنيه)
              </div>
              <p className="text-xs text-slate-600">
                بعد تحويل 5 جنيه، أدخل <strong>رقم الهاتف اللي حوّلت منه فقط</strong> ثم اضغط إرسال، وستتم مراجعة طلبك وتفعيل التحميل فوراً.
              </p>

              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <p className="text-xs text-slate-600 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                تنويه: عند إرسال الطلب، يتم تجهيز البحث خلال مدة تتراوح من <strong>ساعة إلى 24 ساعة</strong>.
              </p>

              <button
                onClick={handleSubmitOrder}
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    جاري إرسال الطلب...
                  </>
                ) : (
                  'إرسال رقم التحويل وطلب فتح الجلسة الثانية'
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
