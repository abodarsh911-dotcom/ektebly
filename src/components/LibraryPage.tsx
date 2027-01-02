import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  Copy,
  Download,
  Loader2,
  Lock,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { fetchPaymentSettings } from '../services/firestoreService';
import { LibraryBook, LibraryOrder, PaymentMethod } from '../types';

interface LibraryPageProps {
  uid: string;
  userName: string;
  userContact?: string;
}

const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;

export function LibraryPage({ uid, userName, userContact }: LibraryPageProps) {
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [myOrders, setMyOrders] = useState<Record<string, LibraryOrder>>({});
  const [vodafoneCash, setVodafoneCash] = useState('—');
  const [instapay, setInstapay] = useState('—');
  const [loading, setLoading] = useState(true);

  const [selectedBook, setSelectedBook] = useState<LibraryBook | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('vodafone_cash');
  const [senderPhone, setSenderPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedKey, setCopiedKey] = useState<'vf' | 'ip' | null>(null);

  const loadLibrary = async () => {
    setLoading(true);
    try {
      const [booksSnap, ordersSnap, pay] = await Promise.all([
        getDocs(query(collection(db, 'library_books'), orderBy('createdAt', 'desc'))),
        uid
          ? getDocs(query(collection(db, 'library_orders'), where('ownerId', '==', uid)))
          : Promise.resolve(null),
        fetchPaymentSettings(),
      ]);

      const loadedBooks: LibraryBook[] = booksSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<LibraryBook, 'id'>),
      }));
      setBooks(loadedBooks);

      const orderMap: Record<string, LibraryOrder> = {};
      if (ordersSnap) {
        ordersSnap.docs.forEach((d) => {
          const data = { id: d.id, ...(d.data() as Omit<LibraryOrder, 'id'>) };
          const existing = orderMap[data.bookId];
          // الأفضلية للموافقة لو الطالب عنده أكتر من طلب لنفس الكتاب
          if (!existing || data.status === 'approved' || existing.status === 'rejected') {
            orderMap[data.bookId] = data;
          }
        });
      }
      setMyOrders(orderMap);

      setVodafoneCash(pay.vodafoneCash || 'غير مضاف بعد');
      setInstapay(pay.instapay || 'غير مضاف بعد');
    } catch {
      setErrorMsg('تعذر تحميل الكتب حالياً، حاول تحديث الصفحة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLibrary();
  }, [uid]);

  const handleCopy = async (text: string, key: 'vf' | 'ip') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // تجاهل
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBook) return;
    setErrorMsg('');
    setSuccessMsg('');

    const cleanPhone = senderPhone.trim().replace(/\s+/g, '');
    if (paymentMethod === 'vodafone_cash' && !EGYPT_PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg('يرجى إدخال رقم فودافون كاش صحيح مكون من 11 رقم.');
      return;
    }
    if (cleanPhone.length < 4) {
      setErrorMsg('يرجى إدخال الرقم أو اسم الحساب الذي قمت بالتحويل منه.');
      return;
    }

    setSubmitting(true);
    try {
      const docRef = await addDoc(collection(db, 'library_orders'), {
        bookId: selectedBook.id,
        bookTitle: selectedBook.title,
        priceEgp: selectedBook.priceEgp,
        ownerId: uid,
        studentName: userName,
        studentContact: userContact || '',
        paymentMethod,
        senderPhone: cleanPhone,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setMyOrders((prev) => ({
        ...prev,
        [selectedBook.id]: {
          id: docRef.id,
          bookId: selectedBook.id,
          bookTitle: selectedBook.title,
          priceEgp: selectedBook.priceEgp,
          ownerId: uid,
          studentName: userName,
          studentContact: userContact || '',
          paymentMethod,
          senderPhone: cleanPhone,
          status: 'pending',
        },
      }));

      setSuccessMsg('تم إرسال طلب الشراء بنجاح! سيتم مراجعته وفتح الكتاب لك قريباً.');
      setSenderPhone('');
      setSelectedBook(null);
    } catch {
      setErrorMsg('تعذر إرسال الطلب حالياً، تأكد من تسجيل الدخول وحاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-16 flex items-center justify-center gap-2 text-sm text-[#94A3B8]">
        <Loader2 className="w-4 h-4 animate-spin text-[#2DD4BF]" />
        <span>جاري تحميل المكتبة الرقمية...</span>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 space-y-8">
      {/* Header */}
      <section className="bg-[#111726] border border-white/[0.08] rounded-2xl p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#2DD4BF] inline-flex items-center gap-1.5">
            <BookOpen className="w-4 h-4" />
            <span>المكتبة الرقمية · PDF</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            الكتب والملخصات الرقمية
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8] max-w-2xl">
            اختر الكتاب، حوّل القيمة على فودافون كاش أو إنستاباي، وأدخل رقمك المرسل منه لفتح التحميل مباشرةً بعد المراجعة.
          </p>
        </div>

        {/* أرقام التحويل الظاهرة مباشرة */}
        <div className="flex flex-wrap gap-3">
          <div className="bg-[#0B0F17] border border-white/[0.08] rounded-xl px-4 py-2.5 flex items-center gap-3">
            <div>
              <div className="text-[10px] text-[#94A3B8]">فودافون كاش</div>
              <div dir="ltr" className="text-xs font-mono font-bold text-white">
                {vodafoneCash}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(vodafoneCash, 'vf')}
              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#2DD4BF] cursor-pointer"
              aria-label="نسخ رقم فودافون كاش"
            >
              {copiedKey === 'vf' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="bg-[#0B0F17] border border-white/[0.08] rounded-xl px-4 py-2.5 flex items-center gap-3">
            <div>
              <div className="text-[10px] text-[#94A3B8]">إنستاباي (InstaPay)</div>
              <div dir="ltr" className="text-xs font-mono font-bold text-white">
                {instapay}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy(instapay, 'ip')}
              className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-[#2DD4BF] cursor-pointer"
              aria-label="نسخ رقم إنستاباي"
            >
              {copiedKey === 'ip' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </section>

      {successMsg && (
        <div className="p-4 rounded-xl border border-[#2DD4BF]/30 bg-[#2DD4BF]/[0.1] text-xs font-semibold text-[#2DD4BF]">
          {successMsg}
        </div>
      )}
      {errorMsg && !selectedBook && (
        <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/[0.1] text-xs font-semibold text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Books Grid — كروت مربعة بحواف دائرية */}
      {books.length === 0 ? (
        <div className="bg-[#111726] border border-white/[0.08] rounded-2xl p-12 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-[#64748B] mx-auto" />
          <p className="text-sm font-bold text-white">لا توجد كتب مضافة حالياً</p>
          <p className="text-xs text-[#94A3B8]">سيتم إضافة الكتب والملخصات الرقمية هنا قريباً.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {books.map((book) => {
            const order = myOrders[book.id];
            const isUnlocked = order?.status === 'approved';
            const isPending = order?.status === 'pending';
            const isRejected = order?.status === 'rejected';

            return (
              <div
                key={book.id}
                className="bg-[#111726] border border-white/[0.08] rounded-2xl overflow-hidden flex flex-col hover:border-[#2DD4BF]/40 transition-colors"
              >
                {/* مربع الغلاف / أول صفحة PDF + القفل */}
                <div className="relative aspect-square bg-[#0B0F17] overflow-hidden flex items-center justify-center">
                  {book.coverUrl ? (
                    <img
                      src={book.coverUrl}
                      alt={book.title}
                      className={`w-full h-full object-cover ${!isUnlocked ? 'opacity-65' : ''}`}
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-[#64748B] p-6 text-center">
                      <BookOpen className="w-12 h-12 text-[#2DD4BF]/60" />
                      <span className="text-xs font-bold text-white/80 line-clamp-2">
                        {book.title}
                      </span>
                      <span className="text-[10px] font-mono">PDF</span>
                    </div>
                  )}

                  {/* علامة القفل */}
                  {!isUnlocked && (
                    <div className="absolute inset-0 bg-[#0B0F17]/45 backdrop-blur-[1px] flex flex-col items-center justify-center gap-2">
                      <div className="w-12 h-12 rounded-2xl bg-[#111726]/90 border border-white/15 flex items-center justify-center text-[#2DD4BF] shadow-lg">
                        <Lock className="w-6 h-6" />
                      </div>
                      {isPending && (
                        <span className="px-2.5 py-1 rounded-full bg-[#F59E0B]/20 border border-[#F59E0B]/40 text-[#FDE68A] text-[10px] font-bold inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          قيد المراجعة
                        </span>
                      )}
                      {isRejected && (
                        <span className="px-2.5 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-bold inline-flex items-center gap-1">
                          <XCircle className="w-3 h-3" />
                          تم الرفض — أعد الإرسال
                        </span>
                      )}
                    </div>
                  )}

                  {/* السعر */}
                  <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-[#0B0F17]/90 border border-white/15 text-xs font-bold text-[#2DD4BF] tabular-nums">
                    {book.priceEgp} ج
                  </div>
                </div>

                {/* التفاصيل والأزرار */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{book.title}</h3>
                    {book.description && (
                      <p className="text-xs text-[#94A3B8] mt-1 line-clamp-2 leading-relaxed">
                        {book.description}
                      </p>
                    )}
                  </div>

                  {isUnlocked ? (
                    <a
                      href={book.pdfUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      download
                      className="w-full py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      <span>تحميل الكتاب (PDF)</span>
                    </a>
                  ) : isPending ? (
                    <button
                      type="button"
                      disabled
                      className="w-full py-2.5 bg-white/[0.04] border border-white/[0.08] text-[#94A3B8] text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 cursor-not-allowed"
                    >
                      <Clock className="w-4 h-4 text-[#F59E0B]" />
                      <span>بانتظار موافقة الإدارة</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setSelectedBook(book);
                      }}
                      className="w-full py-2.5 bg-[#2DD4BF]/15 hover:bg-[#2DD4BF] border border-[#2DD4BF]/40 text-[#2DD4BF] hover:text-[#0B0F17] text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>شراء وفتح الكتاب</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* نافذة تأكيد التحويل وإرسال رقم المحوّل منه */}
      {selectedBook && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#111726] border border-white/[0.12] rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">{selectedBook.title}</h2>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  السعر المطلوب تحويله:{' '}
                  <strong className="text-[#2DD4BF] tabular-nums">{selectedBook.priceEgp} جنيه</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBook(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* أرقام التحويل */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#CBD5E1]">حوّل على أحد الرقمين:</div>
              <div className="grid grid-cols-1 gap-2">
                <div className="bg-[#0B0F17] border border-white/[0.08] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-[#94A3B8]">فودافون كاش</div>
                    <div dir="ltr" className="text-xs font-mono font-bold text-white">
                      {vodafoneCash}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(vodafoneCash, 'vf')}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-[11px] text-[#2DD4BF] cursor-pointer inline-flex items-center gap-1"
                  >
                    {copiedKey === 'vf' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>نسخ</span>
                  </button>
                </div>

                <div className="bg-[#0B0F17] border border-white/[0.08] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-[#94A3B8]">إنستاباي (InstaPay)</div>
                    <div dir="ltr" className="text-xs font-mono font-bold text-white">
                      {instapay}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(instapay, 'ip')}
                    className="px-2.5 py-1 rounded-lg bg-white/[0.05] text-[11px] text-[#2DD4BF] cursor-pointer inline-flex items-center gap-1"
                  >
                    {copiedKey === 'ip' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>نسخ</span>
                  </button>
                </div>
              </div>
            </div>

            <form onSubmit={handleSubmitOrder} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                  طريقة التحويل
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('vodafone_cash')}
                    className={`py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      paymentMethod === 'vodafone_cash'
                        ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                        : 'bg-[#0B0F17] border-white/[0.1] text-[#94A3B8]'
                    }`}
                  >
                    فودافون كاش
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('instapay')}
                    className={`py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                      paymentMethod === 'instapay'
                        ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                        : 'bg-[#0B0F17] border-white/[0.1] text-[#94A3B8]'
                    }`}
                  >
                    إنستاباي
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                  الرقم الذي حوّلت منه *
                </label>
                <input
                  type="text"
                  required
                  value={senderPhone}
                  onChange={(e) => setSenderPhone(e.target.value)}
                  placeholder={paymentMethod === 'vodafone_cash' ? '010XXXXXXXX' : 'رقم الهاتف أو حساب إنستاباي'}
                  dir="ltr"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0F17] text-white border border-white/[0.12] rounded-xl text-center focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/[0.1] text-xs text-red-300">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري إرسال الطلب...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>إرسال طلب الشراء</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
