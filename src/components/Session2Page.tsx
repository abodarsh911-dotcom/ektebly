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
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import { makeSafeId } from '../services/firestoreService';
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
    setPdfFile(file);
  };

  // فحص البصمة السرية محلياً في المتصفح (سريع وبدون رفع الملف للسيرفر -> يتفادى 413)
  const handleAnalyzePdf = async () => {
    if (!pdfFile) {
      setErrorMsg('يرجى رفع ملف PDF الخاص بالبحث أولاً.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const buffer = await pdfFile.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const decoder = new TextDecoder('latin1');
      const rawText = decoder.decode(bytes);

      const markerMatch = rawText.match(/EKTEBLY_VERIFIED_ORDER:([a-zA-Z0-9_-]+)/);
      const foundOrderId = markerMatch ? markerMatch[1] : null;
      const hasEngineTag = rawText.includes('Ektebly-PDF-Engine-v2');
      const isLegacyEkteblyFile = pdfFile.name.includes('اكتب-لي');

      if (!foundOrderId && !hasEngineTag && !isLegacyEkteblyFile) {
        setErrorMsg('هذا الملف غير صادر من منصتنا. يرجى رفع ملف PDF الخاص بالبحث الذي تم إعداده من خلال موقعنا فقط.');
        return;
      }

      // لو فيه orderId حقيقي نجيب بيانات البحث مباشرة من Firestore
      let pulled: ExtractedData | null = null;
      if (foundOrderId && foundOrderId !== 'VERIFIED') {
        try {
          const snap = await getDoc(doc(db, 'orders', foundOrderId));
          if (snap.exists()) {
            const d = snap.data();
            pulled = {
              researchTitle: d.primaryTitle || d.items?.[0]?.researchTitle || pdfFile.name.replace(/\.pdf$/i, ''),
              mainQuestion: d.mainQuestion || d.items?.[0]?.mainQuestion || '',
              subjectLabel: d.primarySubject || d.items?.[0]?.subjectLabel || 'مشروع بحثي',
              language: (d.primaryLanguage || d.items?.[0]?.language || 'ar') as 'ar' | 'en',
              schoolName: d.schoolName || '',
              educationalAdmin: d.educationalAdmin || '',
              teacherName: d.teacherName || '',
              groupName: d.groupName || '',
              members: Array.isArray(d.members) ? d.members : [],
            };
          }
        } catch {
          // لو الطلب مش مقروء لأي سبب هنكمل بالاسم والبيانات الأساسية
        }
      }

      setVerifiedOrderId(foundOrderId || 'VERIFIED');
      setExtractedData(
        pulled || {
          researchTitle: pdfFile.name.replace(/\.pdf$/i, ''),
          subjectLabel: 'مشروع بحثي',
          language: 'ar',
          members: [{ name: currentUser?.fullName || 'طالب 1', subQuestion: '' }],
        }
      );
    } catch {
      setErrorMsg('تعذر قراءة ملف PDF، يرجى التأكد من أن الملف سليم والمحاولة مرة أخرى.');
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

    const uid = auth.currentUser?.uid || currentUser?.uid;
    if (!uid) {
      setErrorMsg('يرجى تسجيل الدخول أولاً.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const orderId = makeSafeId('ord');
      const primaryTitle = (extractedData.researchTitle || 'استمارة الجلسة الثانية').trim().slice(0, 240);
      const primarySubject = (extractedData.subjectLabel || 'مشروع بحثي').trim().slice(0, 120);
      const primaryLanguage = extractedData.language || 'ar';
      const studentName = (currentUser?.fullName || extractedData.members?.[0]?.name || 'طالب')
        .trim()
        .slice(0, 120);
      const members =
        Array.isArray(extractedData.members) && extractedData.members.length > 0
          ? extractedData.members.slice(0, 5)
          : [{ name: studentName, subQuestion: '' }];

      const item: ResearchOrderItem = {
        subjectId: 'session2',
        subjectLabel: primarySubject,
        language: primaryLanguage,
        researchTitle: primaryTitle,
        mainQuestion: extractedData.mainQuestion || '',
      };

      // نفس هيكل الحقول بالضبط اللي في firestoreService.ts (createResearchOrder)
      const cleanedOrder: Record<string, unknown> = {
        id: orderId,
        ownerId: uid,
        studentName,
        packageType: 'session2',
        priceEgp: 5,
        originalPriceEgp: 5,
        educationSystem: 'baccalaureate',
        schoolName: (extractedData.schoolName || '').trim().slice(0, 160),
        educationalAdmin: (extractedData.educationalAdmin || '').trim().slice(0, 160),
        paymentMethod: 'vodafone_cash',
        senderPhone: cleanPhone.slice(0, 20),
        receiptRef: 'session2_no_receipt',
        status: 'pending_review',
        hasGenerationAlert: false,
        subjectsCount: 1,
        primaryTitle,
        primarySubject,
        primaryLanguage,
        items: [item],
        members,
        sourceOrderId: verifiedOrderId || 'VERIFIED',
        mainQuestion: extractedData.mainQuestion || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (extractedData.teacherName) {
        cleanedOrder.teacherName = extractedData.teacherName.trim().slice(0, 120);
      }
      if (extractedData.groupName) {
        cleanedOrder.groupName = extractedData.groupName.trim().slice(0, 120);
      }

      await setDoc(doc(db, 'orders', orderId), cleanedOrder);

      setActiveOrderId(orderId);
      setOrderStatus('pending_review');
      try {
        localStorage.setItem(STORAGE_KEY, orderId);
      } catch {
        // ignore storage errors
      }
    } catch (err: any) {
      const code = err?.code || '';
      const msg = err?.message || '';
      setErrorMsg(`خطأ أثناء تسجيل الطلب (${code || 'UNKNOWN'}): ${msg || 'يرجى المحاولة مرة أخرى.'}`);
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
    <div dir="rtl" className="min-h-[calc(100vh-140px)] bg-[#0B0F17] text-[#F1F5F9] py-10 px-4">
      <div className="max-w-2xl mx-auto bg-[#111726] rounded-2xl shadow-xl border border-white/[0.08] p-6 md:p-8">
        <div className="text-center mb-6">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2DD4BF]/10 border border-[#2DD4BF]/30 text-[#2DD4BF] text-xs font-bold mb-3">
            <FileText className="w-3.5 h-3.5" />
            البكالوريا المصرية — الجلسة الثانية
          </span>
          <h1 className="text-2xl font-bold text-white">استمارة الجلسة الثانية (5 جنيه)</h1>
          <p className="text-sm text-[#94A3B8] mt-2 leading-relaxed">
            ارفع ملف PDF الخاص ببحثك الصادر من منصتنا فقط، وسنقوم بتجهيز استمارة الجلسة الثانية (الجماعي + الفردي لكل طالب) تلقائياً.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-start gap-2">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* الحالة 1: يوجد طلب مسجل بالفعل (مقفول أو مفتوح) */}
        {activeOrderId && (
          <div className="space-y-4">
            {orderStatus === 'completed' ? (
              <div className="p-5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-3">
                <Unlock className="w-10 h-10 text-emerald-400 mx-auto" />
                <h2 className="text-lg font-bold text-emerald-300">تم تأكيد الدفع وفتح استمارة الجلسة الثانية!</h2>
                <p className="text-sm text-[#CBD5E1]">
                  يمكنك الآن تحميل ملف PDF الجلسة الثانية (ورقة العمل الجماعي + 3 ورقات فردية لكل طالب) بالخط العربي الأزرق.
                </p>
                <button
                  onClick={handleDownloadSession2}
                  disabled={downloading}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2DD4BF] hover:bg-[#14B8A6] text-[#0B0F17] font-bold text-sm transition disabled:opacity-60 cursor-pointer"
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
              <div className="p-5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-center space-y-3">
                <Lock className="w-10 h-10 text-amber-400 mx-auto" />
                <h2 className="text-lg font-bold text-amber-300">الاستمارة جاهزة — مقفولة 🔒</h2>
                <p className="text-sm text-[#CBD5E1] leading-relaxed">
                  لن يتم تحميل استمارة الجلسة الثانية إلا بعد تحويل مبلغ <strong className="text-white">5 جنيه</strong> وتأكيده من الإدارة.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-amber-500/30 text-xs font-semibold text-amber-300">
                  <Clock className="w-4 h-4 animate-pulse" />
                  جاري مراجعة طلبك من الإدارة... (رقم الطلب: {activeOrderId.slice(0, 8)})
                </div>
                <p className="text-xs font-medium text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                  تنويه: يتم تنفيذ وتجهيز البحث خلال مدة تتراوح من <strong className="text-white">ساعة إلى 24 ساعة</strong> بعد تأكيد التحويل.
                </p>
              </div>
            )}

            <button
              onClick={handleResetNewOrder}
              className="w-full py-2.5 rounded-xl border border-white/[0.12] text-[#CBD5E1] text-sm font-semibold hover:bg-white/[0.05] transition cursor-pointer"
            >
              إنشاء طلب جلسة ثانية لبحث آخر
            </button>
          </div>
        )}

        {/* الحالة 2: رفع PDF وتحليله */}
        {!activeOrderId && !extractedData && (
          <div className="space-y-4">
            <label className="block border-2 border-dashed border-white/[0.15] hover:border-[#2DD4BF] rounded-xl p-8 text-center cursor-pointer transition bg-[#0B0F17]/60">
              <FileUp className="w-9 h-9 text-[#2DD4BF] mx-auto mb-2" />
              <div className="text-sm font-bold text-white">
                {pdfFile ? pdfFile.name : 'اضغط لاختيار ملف PDF الخاص ببحثك'}
              </div>
              <div className="text-xs text-[#94A3B8] mt-1">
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
              className="w-full py-3 rounded-xl bg-[#2DD4BF] hover:bg-[#14B8A6] text-[#0B0F17] font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  جاري التحقق من البصمة السرية للملف...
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
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-200">
                <div className="font-bold">تم التحقق من البحث بنجاح!</div>
                <div className="text-xs text-emerald-300/90 mt-1">
                  العنوان: {extractedData.researchTitle || '—'} | عدد الطلاب: {extractedData.members?.length || 0}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#0B0F17]/70 border border-white/[0.08] space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Lock className="w-4 h-4 text-amber-400" />
                لن يتم تحميل الاستمارة إلا بعد تأكيد التحويل (5 جنيه)
              </div>
              <p className="text-xs text-[#94A3B8]">
                بعد تحويل 5 جنيه، أدخل <strong className="text-white">رقم الهاتف اللي حوّلت منه فقط</strong> ثم اضغط إرسال، وستتم مراجعة طلبك وتفعيل التحميل فوراً.
              </p>

              <div className="relative">
                <Phone className="w-4 h-4 text-[#64748B] absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full pr-9 pl-3 py-2.5 rounded-xl bg-[#111726] border border-white/[0.12] text-white placeholder-[#64748B] text-sm focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]"
                />
              </div>

              <p className="text-xs text-[#2DD4BF] bg-[#2DD4BF]/10 border border-[#2DD4BF]/20 rounded-lg px-3 py-2">
                تنويه: عند إرسال الطلب، يتم تجهيز البحث خلال مدة تتراوح من <strong className="text-white">ساعة إلى 24 ساعة</strong>.
              </p>

              <button
                onClick={handleSubmitOrder}
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#2DD4BF] hover:bg-[#14B8A6] text-[#0B0F17] font-bold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 cursor-pointer"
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
