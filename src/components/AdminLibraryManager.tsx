import { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FileUp,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { LibraryBook, LibraryOrder } from '../types';

const SUPABASE_URL = 'https://vuxgygafchfuusrgznvv.supabase.co';
const SUPABASE_KEY = 'sb_publishable_d_jAfyDenQRFuCX5aety2g_rIrn5uRh';
const SUPABASE_BUCKET = 'library';

async function uploadToSupabase(file: File, folder: 'pdfs' | 'covers'): Promise<string> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filePath = `${folder}/${Date.now()}_${safeName}`;
  const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${filePath}`;

  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': file.type || (folder === 'pdfs' ? 'application/pdf' : 'image/jpeg'),
      'x-upsert': 'true',
    },
    body: file,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `HTTP ${res.status}`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${filePath}`;
}

export function AdminLibraryManager() {
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [orders, setOrders] = useState<LibraryOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // فورم إضافة كتاب
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceEgp, setPriceEgp] = useState<number>(30);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [booksSnap, ordersSnap] = await Promise.all([
        getDocs(query(collection(db, 'library_books'), orderBy('createdAt', 'desc'))),
        getDocs(query(collection(db, 'library_orders'), orderBy('createdAt', 'desc'))),
      ]);

      setBooks(
        booksSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LibraryBook, 'id'>),
        }))
      );
      setOrders(
        ordersSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<LibraryOrder, 'id'>),
        }))
      );
      setMsg(null);
    } catch {
      setMsg({
        type: 'err',
        text: 'تعذر تحميل بيانات المكتبة من Firestore. تأكد من عمل Publish لقواعد Firestore الجديدة.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);

    if (!title.trim()) {
      setMsg({ type: 'err', text: 'يرجى إدخال اسم الكتاب.' });
      return;
    }
    if (!pdfFile) {
      setMsg({ type: 'err', text: 'يرجى اختيار ملف الـ PDF من جهازك.' });
      return;
    }

    setSaving(true);
    try {
      // 1. رفع ملف الـ PDF على Supabase
      setUploadStatus('جاري رفع ملف الـ PDF...');
      const pdfUrl = await uploadToSupabase(pdfFile, 'pdfs');

      // 2. رفع صورة الغلاف لو المستخدم اختارها
      let coverUrl = '';
      if (coverFile) {
        setUploadStatus('جاري رفع صورة الغلاف...');
        coverUrl = await uploadToSupabase(coverFile, 'covers');
      }

      // 3. حفظ بيانات الكتاب في Firestore
      setUploadStatus('جاري حفظ الكتاب في قاعدة البيانات...');
      const docRef = await addDoc(collection(db, 'library_books'), {
        title: title.trim(),
        description: description.trim(),
        priceEgp: Math.max(1, Number(priceEgp) || 1),
        pdfUrl,
        coverUrl,
        createdAt: serverTimestamp(),
      });

      setBooks((prev) => [
        {
          id: docRef.id,
          title: title.trim(),
          description: description.trim(),
          priceEgp: Math.max(1, Number(priceEgp) || 1),
          pdfUrl,
          coverUrl,
        },
        ...prev,
      ]);

      setTitle('');
      setDescription('');
      setPriceEgp(30);
      setPdfFile(null);
      setCoverFile(null);
      setMsg({ type: 'ok', text: 'تم رفع الكتاب وإضافته إلى المكتبة بنجاح!' });
    } catch (err) {
      setMsg({
        type: 'err',
        text:
          err instanceof Error
            ? `فشل رفع الكتاب: ${err.message}`
            : 'فشل رفع الكتاب على Supabase، تأكد من صلاحيات bucket library.',
      });
    } finally {
      setSaving(false);
      setUploadStatus('');
    }
  };

  const handleDeleteBook = async (bookId: string) => {
    if (!window.confirm('هل أنت متأكد من حذف هذا الكتاب؟')) return;
    try {
      await deleteDoc(doc(db, 'library_books', bookId));
      setBooks((prev) => prev.filter((b) => b.id !== bookId));
      setMsg({ type: 'ok', text: 'تم حذف الكتاب.' });
    } catch {
      setMsg({ type: 'err', text: 'تعذر حذف الكتاب.' });
    }
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: 'approved' | 'rejected'
  ) => {
    try {
      await updateDoc(doc(db, 'library_orders', orderId), {
        status,
        updatedAt: serverTimestamp(),
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status } : o))
      );
      setMsg({
        type: 'ok',
        text:
          status === 'approved'
            ? 'تمت الموافقة! الكتاب اتفتح للطالب للتحميل الآن.'
            : 'تم رفض الطلب.',
      });
    } catch {
      setMsg({ type: 'err', text: 'تعذر تحديث حالة الطلب.' });
    }
  };

  const pendingCount = orders.filter((o) => o.status === 'pending').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
      <div className="bg-[#111726] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#2DD4BF]/[0.12] text-[#2DD4BF]">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">إدارة المكتبة الرقمية</h2>
              <p className="text-xs text-[#94A3B8]">
                إضافة الكتب ومراجعة طلبات الشراء ({pendingCount} طلب معلق)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#F1F5F9] bg-[#0B0F17] border border-white/[0.08] hover:border-white/20 rounded-xl cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>

        {msg && (
          <div
            className={`p-3 rounded-xl border text-xs ${
              msg.type === 'ok'
                ? 'bg-[#2DD4BF]/[0.1] border-[#2DD4BF]/30 text-[#2DD4BF]'
                : 'bg-red-500/[0.1] border-red-500/30 text-red-300'
            }`}
          >
            {msg.text}
          </div>
        )}

        {/* فورم إضافة كتاب جديد بالرفع المباشر على Supabase */}
        <form onSubmit={handleAddBook} className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">اسم الكتاب *</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: ملخص الفيزياء النهائي"
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-xl focus:outline-none focus:border-[#2DD4BF]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">السعر (جنيه) *</label>
            <input
              type="number"
              min={1}
              required
              value={priceEgp}
              onChange={(e) => setPriceEgp(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-xl tabular-nums focus:outline-none focus:border-[#2DD4BF]"
            />
          </div>

          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">رفع ملف PDF *</label>
            <label className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-[#CBD5E1] border border-dashed border-white/[0.2] hover:border-[#2DD4BF] rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors">
              <span className="inline-flex items-center gap-2 truncate">
                <FileUp className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                <span className="truncate text-xs">
                  {pdfFile ? pdfFile.name : 'اضغط لاختيار ملف الـ PDF من جهازك'}
                </span>
              </span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="sm:col-span-5">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">
              صورة الغلاف (اختياري)
            </label>
            <label className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-[#CBD5E1] border border-dashed border-white/[0.2] hover:border-[#2DD4BF] rounded-xl flex items-center justify-between gap-2 cursor-pointer transition-colors">
              <span className="inline-flex items-center gap-2 truncate">
                <ImageIcon className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                <span className="truncate text-xs">
                  {coverFile ? coverFile.name : 'اضغط لاختيار صورة الغلاف (اختياري)'}
                </span>
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>

          <div className="sm:col-span-4">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1">وصف قصير</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="عدد الصفحات أو محتوى الكتاب..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-xl focus:outline-none focus:border-[#2DD4BF]"
            />
          </div>

          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{uploadStatus || 'جاري الرفع...'}</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>إضافة الكتاب</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* طلبات شراء الكتب */}
        <div className="space-y-3 pt-4 border-t border-white/[0.06]">
          <h3 className="text-sm font-bold text-white">طلبات شراء الكتب ({orders.length})</h3>
          {orders.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">لا توجد طلبات شراء كتب حتى الآن.</p>
          ) : (
            <div className="overflow-x-auto border border-white/[0.08] rounded-xl">
              <table className="w-full text-right text-xs min-w-[680px]">
                <thead className="bg-white/[0.03] text-[#94A3B8] border-b border-white/[0.08]">
                  <tr>
                    <th className="px-3.5 py-2.5">الطالب</th>
                    <th className="px-3.5 py-2.5">الكتاب</th>
                    <th className="px-3.5 py-2.5">السعر</th>
                    <th className="px-3.5 py-2.5">رقم التحويل</th>
                    <th className="px-3.5 py-2.5">الحالة</th>
                    <th className="px-3.5 py-2.5">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-white/[0.02]">
                      <td className="px-3.5 py-3 text-white font-semibold">{ord.studentName}</td>
                      <td className="px-3.5 py-3 text-[#CBD5E1]">{ord.bookTitle}</td>
                      <td className="px-3.5 py-3 text-[#2DD4BF] font-bold tabular-nums">{ord.priceEgp} ج</td>
                      <td dir="ltr" className="px-3.5 py-3 font-mono text-white text-right">
                        {ord.senderPhone} ({ord.paymentMethod === 'instapay' ? 'InstaPay' : 'VF Cash'})
                      </td>
                      <td className="px-3.5 py-3">
                        {ord.status === 'approved' ? (
                          <span className="inline-flex items-center gap-1 text-[#2DD4BF] font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> مقبول
                          </span>
                        ) : ord.status === 'rejected' ? (
                          <span className="inline-flex items-center gap-1 text-red-300 font-bold">
                            <XCircle className="w-3.5 h-3.5" /> مرفوض
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#FDE68A] font-bold">
                            <Clock className="w-3.5 h-3.5" /> قيد المراجعة
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-1.5">
                          {ord.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateOrderStatus(ord.id, 'approved')}
                              className="px-2.5 py-1 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" /> موافقة
                            </button>
                          )}
                          {ord.status !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => void handleUpdateOrderStatus(ord.id, 'rejected')}
                              className="px-2.5 py-1 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" /> رفض
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* قائمة الكتب الحالية */}
        <div className="space-y-3 pt-4 border-t border-white/[0.06]">
          <h3 className="text-sm font-bold text-white">الكتب المضافة حالياً ({books.length})</h3>
          {books.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">لم تضف أي كتب بعد.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {books.map((book) => (
                <div
                  key={book.id}
                  className="bg-[#0B0F17] border border-white/[0.08] rounded-xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-white truncate">{book.title}</div>
                    <div className="text-[11px] text-[#2DD4BF] tabular-nums">{book.priceEgp} جنيه</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBook(book.id)}
                    className="p-2 text-red-300 hover:bg-red-500/15 rounded-lg cursor-pointer shrink-0"
                    aria-label="حذف الكتاب"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
