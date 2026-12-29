import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileText,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  fetchMyOrders,
  fetchOrderResearchSections,
  formatArabicDate,
} from '../services/firestoreService';
import { ResearchOrder } from '../types';
import {
  generateAndDownloadOrderPdf,
  generateAndDownloadSubjectPdf,
} from '../utils/pdfGenerator';

interface MyOrdersProps {
  uid: string;
  canWriteCloud: boolean;
  onRequireGoogleSync: () => void;
  onStartNewOrder: () => void;
}

export function MyOrders({
  uid,
  canWriteCloud,
  onRequireGoogleSync,
  onStartNewOrder,
}: MyOrdersProps) {
  const [orders, setOrders] = useState<ResearchOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [progressText, setProgressText] = useState('');

  const loadOrders = async () => {
    if (!canWriteCloud) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await fetchMyOrders(uid);
      setOrders(data);
    } catch {
      setErrorMsg('تعذر تحديث قائمة الطلبات حالياً، يرجى إعادة المحاولة.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, [uid, canWriteCloud]);

  const handleDownloadPdf = async (order: ResearchOrder, subjectIndex?: number) => {
    const dlKey = subjectIndex !== undefined ? `${order.id}_${subjectIndex}` : order.id;
    setDownloadingId(dlKey);
    setProgressText('جاري تحضير ملف الـ PDF...');
    setErrorMsg('');

    try {
      if (subjectIndex === undefined && order.customPdfUrl) {
        const a = document.createElement('a');
        a.href = order.customPdfUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = `اكتب-لي-${order.primarySubject}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }

      const sections = await fetchOrderResearchSections(order.id);
      if (sections.length === 0) {
        setErrorMsg('ملف البحث لا يزال قيد التجهيز النهائي، يرجى المحاولة بعد قليل.');
        return;
      }

      if (subjectIndex !== undefined) {
        const subjSections = sections.filter((s) => s.subjectIndex === subjectIndex);
        if (subjSections.length === 0) {
          setErrorMsg('بحث هذه المادة لا يزال قيد التجهيز النهائي.');
          return;
        }
        await generateAndDownloadSubjectPdf(order, subjectIndex, sections, (_cur, _total, label) => {
          setProgressText(label);
        });
      } else {
        await generateAndDownloadOrderPdf(order, sections, (_cur, _total, label) => {
          setProgressText(label);
        });
      }
    } catch {
      setErrorMsg('تعذر تحميل الملف حالياً، يرجى المحاولة مرة أخرى.');
    } finally {
      setDownloadingId(null);
      setProgressText('');
    }
  };

  // STRICT STUDENT-FACING STATUS DISPLAY:
  // Never exposes API/AI/quota/error state. If an internal generation alert occurs,
  // order.status stays 'preparing' ("جاري إعداد البحث") seamlessly!
  const renderStatus = (status: ResearchOrder['status']) => {
    if (status === 'pending_review') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FBBF24]">
          <Clock className="w-3.5 h-3.5" />
          قيد المراجعة
        </span>
      );
    }
    if (status === 'preparing') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          جاري إعداد البحث
        </span>
      );
    }
    if (status === 'completed') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2DD4BF]">
          <CheckCircle2 className="w-3.5 h-3.5" />
          جاهز للتحميل
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-300">
        <XCircle className="w-3.5 h-3.5" />
        مرفوض
      </span>
    );
  };

  if (!canWriteCloud) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-8">
          <h1 className="text-xl font-extrabold text-white mb-2">مزامنة الطلبات السحابية</h1>
          <p className="text-sm text-[#94A3B8] mb-6 leading-relaxed">
            لمتابعة طلباتك المحفوظة وتحميل ملفات الـ PDF الجاهزة من أي جهاز، يرجى المتابعة بحساب Google.
          </p>
          <button
            type="button"
            onClick={onRequireGoogleSync}
            className="px-6 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg cursor-pointer"
          >
            المتابعة بحساب Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.08] pb-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold text-white">طلباتي</h1>
          <p className="text-xs text-[#94A3B8] mt-1">
            متابعة حالة أبحاثك وتحميل الملفات الجاهزة بصيغة PDF فقط.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#F1F5F9] border border-white/[0.08] bg-[#111726] hover:bg-white/[0.06] rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الحالة</span>
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 bg-[#F59E0B]/10 border border-[#F59E0B]/25 rounded-lg text-xs text-[#FBBF24]">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-28 bg-[#111726] border border-white/[0.08] rounded-xl animate-pulse" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-12 text-center">
          <FileText className="w-8 h-8 text-[#64748B] mx-auto mb-3" />
          <h2 className="text-lg font-bold text-white mb-1">لا توجد طلبات مسجلة بعد</h2>
          <p className="text-sm text-[#94A3B8] mb-6">ابدأ بإنشاء طلب بحث جديد لمادة واحدة أو باكج البكالوريا (4 مواد).</p>
          <button
            type="button"
            onClick={onStartNewOrder}
            className="px-6 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg cursor-pointer"
          >
            طلب بحث جديد
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {orders.map((order) => (
            <article
              key={order.id}
              className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-5 hover:border-white/[0.15] transition-colors"
            >
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
                  {renderStatus(order.status)}
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span>{order.packageType === 'single' ? 'مادة واحدة' : 'باكج البكالوريا (4 مواد)'}</span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="font-mono tabular-nums text-[#F1F5F9]">{order.priceEgp} جنيه</span>
                  <span aria-hidden="true" className="text-white/20">·</span>
                  <span className="font-mono tabular-nums">{formatArabicDate(order.createdAt)}</span>
                </div>

                <h3 className="text-base font-bold text-white leading-snug">
                  {order.items?.[0]?.trackLabel
                    ? `${order.items[0].trackLabel} — ${order.items.length} مواد`
                    : order.primaryTitle}
                </h3>

                <div className="text-xs text-[#94A3B8]">
                  <span>{order.schoolName}</span>
                  <span className="mx-2 text-white/20">·</span>
                  <span className="tabular-nums">{order.members?.length || 3} طلاب</span>
                  <span className="mx-2 text-white/20">·</span>
                  <span>{order.items?.map((i) => i.subjectLabel).join('، ')}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 md:justify-end">
                {order.status === 'completed' && order.packageType === 'bundle4' && order.items?.length > 1 ? (
                  order.items.map((it, sIdx) => {
                    const dlKey = `${order.id}_${sIdx}`;
                    return (
                      <button
                        key={it.subjectId || sIdx}
                        type="button"
                        disabled={downloadingId !== null}
                        onClick={() => void handleDownloadPdf(order, sIdx)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>
                          {downloadingId === dlKey
                            ? progressText || 'جاري التحميل...'
                            : `PDF: ${it.subjectLabel}`}
                        </span>
                      </button>
                    );
                  })
                ) : order.status === 'completed' ? (
                  <button
                    type="button"
                    disabled={downloadingId !== null}
                    onClick={() => void handleDownloadPdf(order)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {downloadingId === order.id
                        ? progressText || 'جاري التحميل...'
                        : 'تحميل البحث (PDF)'}
                    </span>
                  </button>
                ) : order.status === 'preparing' ? (
                  <div className="text-xs text-[#94A3B8] whitespace-nowrap">
                    سيظهر زر التحميل فور الانتهاء
                  </div>
                ) : order.status === 'pending_review' ? (
                  <div className="text-xs text-[#FBBF24] whitespace-nowrap">
                    جاري التحقق من التحويل
                  </div>
                ) : (
                  <div className="text-xs text-red-300 whitespace-nowrap">
                    تواصل مع الدعم الفني للاستفسار
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
