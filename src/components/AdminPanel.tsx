import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileUp,
  RefreshCw,
  Search,
  Settings,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminApiConfig,
  fetchAllOrdersForAdmin,
  fetchAllUsersForAdmin,
  fetchOrderReceiptUrl,
  fetchOrderResearchSections,
  fetchPaymentSettings,
  fetchPricingSettings,
  fetchSystemAlertsForAdmin,
  formatArabicDate,
  LiveGenerationProgress,
  resolveSystemAlert,
  runAutomatedResearchGeneration,
  saveAdminApiConfig,
  savePaymentSettings,
  savePricingSettings,
  updateOrderAdminStatus,
  uploadCustomPdfForOrder,
} from '../services/firestoreService';
import {
  AdminApiConfig,
  DEFAULT_PRICING_SETTINGS,
  PricingSettings,
  ResearchOrder,
  SystemAlert,
  UserProfile,
} from '../types';
import {
  generateAndDownloadOrderPdf,
  generateAndDownloadSubjectPdf,
} from '../utils/pdfGenerator';
import { getMembersForOrderItem } from '../data/curriculum';

type AdminSection = 'orders' | 'users' | 'settings' | 'alerts';

const MAX_PARALLEL_JOBS = 5;

interface AdminPanelProps {
  pricingSettings?: PricingSettings;
  onPricingUpdated?: (pricing: PricingSettings) => void;
  hasCloudAuth?: boolean;
  onRequireGoogleSync?: () => void;
}

export function AdminPanel({
  pricingSettings,
  onPricingUpdated,
  hasCloudAuth = true,
  onRequireGoogleSync,
}: AdminPanelProps) {
  const [section, setSection] = useState<AdminSection>('orders');
  const [orders, setOrders] = useState<ResearchOrder[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [alerts, setAlerts] = useState<SystemAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'all' | ResearchOrder['status']>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Parallel generation progress (up to 5 simultaneous jobs)
  const [activeJobs, setActiveJobs] = useState<Record<string, LiveGenerationProgress>>({});
  const [finishedAtMap, setFinishedAtMap] = useState<Record<string, number>>({});
  const [expandedJobs, setExpandedJobs] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [exportingPdfOrderId, setExportingPdfOrderId] = useState<string | null>(null);
  const [genProgressMsg, setGenProgressMsg] = useState('');
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal states
  const [receiptModal, setReceiptModal] = useState<{ order: ResearchOrder; url: string } | null>(null);
  const [detailsModal, setDetailsModal] = useState<ResearchOrder | null>(null);

  // Settings state
  const [vodafoneCash, setVodafoneCash] = useState('');
  const [instapay, setInstapay] = useState('');
  const [pricingForm, setPricingForm] = useState<PricingSettings>(
    pricingSettings || DEFAULT_PRICING_SETTINGS
  );
  const [apiConfig, setApiConfig] = useState<AdminApiConfig>({
    keyTier: 'server_default',
    apiKey: '',
    modelName: 'gemini-3.5-flash-lite',
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const refreshOrdersAndAlertsSilent = async () => {
    if (!hasCloudAuth) return;
    try {
      const [ords, alts] = await Promise.all([
        fetchAllOrdersForAdmin(),
        fetchSystemAlertsForAdmin(),
      ]);
      setOrders(ords);
      setAlerts(alts);
    } catch {
      // Keep UI calm while sibling jobs are still running
    }
  };

  const loadAll = async () => {
    if (!hasCloudAuth) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [ords, usrs, alts, pay, livePricing, api] = await Promise.all([
        fetchAllOrdersForAdmin(),
        fetchAllUsersForAdmin(),
        fetchSystemAlertsForAdmin(),
        fetchPaymentSettings(),
        fetchPricingSettings(),
        fetchAdminApiConfig(),
      ]);
      setOrders(ords);
      setUsers(usrs);
      setAlerts(alts);
      setVodafoneCash(pay.vodafoneCash);
      setInstapay(pay.instapay);
      setPricingForm(livePricing);
      onPricingUpdated?.(livePricing);
      setApiConfig({
        keyTier: api.keyTier || 'server_default',
        apiKey: api.apiKey || '',
        modelName: api.modelName || 'gemini-3.5-flash-lite',
      });
    } catch {
      setBannerMsg({ type: 'err', text: 'تعذر تحميل بعض بيانات لوحة التحكم. تحقق من صلاحيات الحساب.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [hasCloudAuth]);

  const jobList = useMemo(
    () => Object.values(activeJobs).sort((a, b) => b.startedAtMs - a.startedAtMs),
    [activeJobs]
  );

  const runningJobsCount = useMemo(
    () => jobList.filter((j) => j.phase !== 'done' && j.phase !== 'error').length,
    [jobList]
  );

  // Single live ticking stopwatch while at least one parallel job is actively running
  useEffect(() => {
    if (runningJobsCount === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [runningJobsCount]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const getJobElapsedSec = (job: LiveGenerationProgress) => {
    const end = finishedAtMap[job.orderId] || nowMs;
    return Math.max(0, Math.floor((end - job.startedAtMs) / 1000));
  };

  const stats = useMemo(() => {
    const total = orders.length;
    const pending = orders.filter((o) => o.status === 'pending_review').length;
    const approved = orders.filter((o) => o.status === 'preparing' || o.status === 'completed').length;
    const completed = orders.filter((o) => o.status === 'completed').length;
    const unresolvedAlerts = alerts.filter((a) => !a.resolved).length;
    return { total, pending, approved, completed, unresolvedAlerts };
  }, [orders, alerts]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (filterStatus !== 'all' && o.status !== filterStatus) return false;
      if (!q) return true;
      return (
        o.primaryTitle.toLowerCase().includes(q) ||
        o.studentName.toLowerCase().includes(q) ||
        o.senderPhone.includes(q) ||
        o.schoolName.toLowerCase().includes(q) ||
        o.primarySubject.toLowerCase().includes(q)
      );
    });
  }, [orders, filterStatus, searchQuery]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.phone || '').includes(q)
    );
  }, [users, searchQuery]);

  const handleOpenReceipt = async (order: ResearchOrder) => {
    try {
      const url = await fetchOrderReceiptUrl(order);
      if (!url) {
        setBannerMsg({ type: 'err', text: 'لم يتم العثور على صورة إثبات الدفع لهذا الطلب.' });
        return;
      }
      setReceiptModal({ order, url });
    } catch {
      setBannerMsg({ type: 'err', text: 'تعذر عرض صورة إثبات الدفع.' });
    }
  };

  const isOrderRunning = (orderId: string) => {
    const job = activeJobs[orderId];
    return Boolean(job && job.phase !== 'done' && job.phase !== 'error');
  };

  const handleDismissJob = (orderId: string) => {
    setActiveJobs((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    setFinishedAtMap((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const handleClearFinishedJobs = () => {
    setActiveJobs((prev) => {
      const next: Record<string, LiveGenerationProgress> = {};
      for (const [id, job] of Object.entries(prev)) {
        if (job.phase !== 'done' && job.phase !== 'error') {
          next[id] = job;
        }
      }
      return next;
    });
  };

  const handleApproveAndGenerate = (order: ResearchOrder) => {
    if (isOrderRunning(order.id)) return;
    if (runningJobsCount >= MAX_PARALLEL_JOBS) {
      setBannerMsg({
        type: 'err',
        text: `وصلت للحد الأقصى (${MAX_PARALLEL_JOBS} أبحاث بالتوازي). انتظر انتهاء أحد الأبحاث ثم ابدأ التالي.`,
      });
      return;
    }

    setBannerMsg(null);
    const startedAtMs = Date.now();
    setFinishedAtMap((prev) => {
      const next = { ...prev };
      delete next[order.id];
      return next;
    });
    setActiveJobs((prev) => ({
      ...prev,
      [order.id]: {
        orderId: order.id,
        orderTitle: order.primaryTitle,
        phase: 'blueprint',
        currentSubjectLabel: order.primarySubject,
        completedSections: 0,
        totalSections: (order.items?.length || 1) * 8,
        totalWords: 0,
        targetTotalWords: (order.items?.length || 1) * 5750,
        percent: 2,
        liveSnippet: '',
        message: 'جاري اعتماد الطلب وتحضير خطة البحث...',
        startedAtMs,
        activeModel: apiConfig.modelName || 'gemini-3.5-flash-lite',
        sections: [],
      },
    }));
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, status: 'preparing', hasGenerationAlert: false } : o
      )
    );

    // Fire asynchronously so up to 5 orders can generate in parallel without blocking each other
    void (async () => {
      const res = await runAutomatedResearchGeneration(order, apiConfig, (progress) => {
        setActiveJobs((prev) => ({ ...prev, [order.id]: progress }));
      });

      setFinishedAtMap((prev) => ({ ...prev, [order.id]: Date.now() }));

      if (res.ok) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id ? { ...o, status: 'completed', hasGenerationAlert: false } : o
          )
        );
        setBannerMsg({
          type: 'ok',
          text: `تم إعداد البحث «${order.primaryTitle}» بنجاح (${(res.totalWords || 0).toLocaleString('ar-EG')} كلمة) وأصبح متاحاً للطالب بصيغة PDF.`,
        });
      } else {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === order.id ? { ...o, status: 'preparing', hasGenerationAlert: true } : o
          )
        );
        setBannerMsg({
          type: 'err',
          text: `تنبيه داخلي للأدمن (${order.primarySubject}): ${res.alertMessage} — يظل الطلب ظاهراً للطالب بحالة "جاري إعداد البحث" دون إظهار أي خطأ.`,
        });
      }

      await refreshOrdersAndAlertsSilent();
    })();
  };

  const handleReject = async (order: ResearchOrder) => {
    await updateOrderAdminStatus(order.id, { status: 'rejected', hasGenerationAlert: false });
    setBannerMsg({ type: 'ok', text: 'تم رفض الطلب وتحديث حالته.' });
    await refreshOrdersAndAlertsSilent();
  };

  const handleUploadCustomPdf = async (order: ResearchOrder, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBannerMsg(null);
    try {
      await uploadCustomPdfForOrder(order, file);
      setBannerMsg({ type: 'ok', text: 'تم رفع ملف الـ PDF وإتاحته للطالب للتحميل المباشر.' });
      await refreshOrdersAndAlertsSilent();
    } catch (err) {
      setBannerMsg({ type: 'err', text: err instanceof Error ? err.message : 'تعذر رفع ملف الـ PDF.' });
    }
  };

  const handleDownloadPdf = async (order: ResearchOrder, subjectIndex?: number) => {
    try {
      if (subjectIndex === undefined && order.customPdfUrl) {
        const a = document.createElement('a');
        a.href = order.customPdfUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.download = `اكتب-لي-${order.primarySubject}.pdf`;
        a.click();
        return;
      }
      const sections = await fetchOrderResearchSections(order.id);
      if (sections.length === 0) {
        setBannerMsg({ type: 'err', text: 'لا توجد أقسام مولدة بعد لهذا الطلب.' });
        return;
      }
      setExportingPdfOrderId(order.id);
      if (subjectIndex !== undefined) {
        const subjSections = sections.filter((s) => s.subjectIndex === subjectIndex);
        if (subjSections.length === 0) {
          setBannerMsg({ type: 'err', text: 'لم يتم توليد أقسام هذه المادة بعد.' });
          return;
        }
        await generateAndDownloadSubjectPdf(order, subjectIndex, sections, (_c, _t, label) => {
          setGenProgressMsg(label);
        });
      } else {
        await generateAndDownloadOrderPdf(order, sections, (_c, _t, label) => {
          setGenProgressMsg(label);
        });
      }
    } catch {
      setBannerMsg({ type: 'err', text: 'تعذر تجهيز ملف الـ PDF حالياً.' });
    } finally {
      setExportingPdfOrderId(null);
      setGenProgressMsg('');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMsg(null);

    const sPrice = Math.round(Number(pricingForm.singlePrice));
    const sOld = Math.round(Number(pricingForm.singleOldPrice));
    const bPrice = Math.round(Number(pricingForm.bundle4Price));
    const bOld = Math.round(Number(pricingForm.bundle4OldPrice));

    if (!Number.isFinite(sPrice) || sPrice < 1 || sPrice > 10000 || !Number.isFinite(bPrice) || bPrice < 1 || bPrice > 10000) {
      setBannerMsg({ type: 'err', text: 'يرجى إدخال أسعار صحيحة بين 1 و 10000 جنيه.' });
      return;
    }
    if (sOld < sPrice || bOld < bPrice) {
      setBannerMsg({ type: 'err', text: 'السعر قبل الخصم يجب أن يكون مساوياً أو أكبر من السعر الحالي.' });
      return;
    }

    setSavingSettings(true);
    try {
      const [, savedPricing] = await Promise.all([
        savePaymentSettings(vodafoneCash, instapay),
        savePricingSettings({
          singlePrice: sPrice,
          singleOldPrice: sOld,
          bundle4Price: bPrice,
          bundle4OldPrice: bOld,
        }),
        saveAdminApiConfig({
          apiKey: apiConfig.apiKey || '',
          keyTier: apiConfig.keyTier,
          modelName: apiConfig.modelName || 'gemini-3.5-flash-lite',
        }),
      ]);
      setPricingForm(savedPricing);
      onPricingUpdated?.(savedPricing);
      setBannerMsg({
        type: 'ok',
        text: 'تم حفظ الأسعار وأرقام الدفع وإعدادات مفتاح التوليد على Firebase بنجاح.',
      });
    } catch {
      setBannerMsg({ type: 'err', text: 'تعذر حفظ الإعدادات، تحقق من الصلاحيات.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    await resolveSystemAlert(alertId);
    await loadAll();
  };

  const statusText = (s: ResearchOrder['status']) => {
    if (s === 'pending_review') return 'قيد المراجعة';
    if (s === 'preparing') return 'جاري الإعداد';
    if (s === 'completed') return 'مكتمل (PDF)';
    return 'مرفوض';
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold text-white">لوحة تحكم الإدارة</h1>
          <p className="text-xs text-[#94A3B8] mt-1">
            مراجعة طلبات الأبحاث، اعتماد المدفوعات، إدارة الإعدادات ومراقبة سجل التنبيهات الداخلي.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#F1F5F9] bg-[#111726] border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded-lg cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث البيانات</span>
        </button>
      </div>

      {!hasCloudAuth && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[#F59E0B]/[0.1] border border-[#F59E0B]/30 rounded-xl">
          <p className="text-xs text-[#FDE68A] leading-relaxed">
            تم فتح لوحة الإدارة برقم الهاتف. لقراءة الطلبات وحفظ الأسعار وتوليد الأبحاث بأمان عبر قواعد حماية Firebase، يرجى تأكيد الدخول بحساب Google المعتمد كأدمن.
          </p>
          {onRequireGoogleSync && (
            <button
              type="button"
              onClick={onRequireGoogleSync}
              className="px-4 py-2 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              الدخول بحساب Google
            </button>
          )}
        </div>
      )}

      {/* KPI Strip — Variation 1 stat cards with top teal hairline */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'إجمالي الطلبات', value: stats.total, color: 'text-white' },
          { label: 'المعلقة (قيد المراجعة)', value: stats.pending, color: 'text-[#F59E0B]' },
          { label: 'التوليد المتوازي الآن', value: `${runningJobsCount} / ${MAX_PARALLEL_JOBS}`, color: runningJobsCount > 0 ? 'text-[#2DD4BF]' : 'text-white' },
          { label: 'تنبيهات غير معالجة', value: stats.unresolvedAlerts, color: stats.unresolvedAlerts > 0 ? 'text-red-400' : 'text-white' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="stat-card-accent bg-[#111726] border border-white/[0.08] rounded-xl px-5 py-4"
          >
            <div className="font-mono text-[11px] text-[#94A3B8] tracking-wide mb-2">{kpi.label}</div>
            <div className={`text-3xl font-bold font-mono tabular-nums leading-none ${kpi.color}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-white/[0.03] border border-white/[0.08] rounded-xl overflow-x-auto max-w-full">
          {(
            [
              { id: 'orders', label: 'الطلبات الجديدة', icon: CheckCircle2 },
              { id: 'users', label: 'العملاء المسجلين', icon: Users },
              { id: 'settings', label: 'الإعدادات', icon: Settings },
              { id: 'alerts', label: `سجل التنبيهات (${stats.unresolvedAlerts})`, icon: AlertTriangle },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = section === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSection(t.id);
                  setBannerMsg(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'bg-[#2DD4BF] text-[#0B0F17] font-bold' : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {(section === 'orders' || section === 'users') && (
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={section === 'orders' ? 'بحث بعنوان البحث أو الهاتف...' : 'بحث بالاسم أو البريد...'}
              className="w-full pr-9 pl-3 py-2 text-xs border border-white/[0.08] rounded-lg bg-[#111726] text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
        )}
      </div>

      {/* Live Feedback Banner */}
      {bannerMsg && (
        <div
          className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
            bannerMsg.type === 'ok'
              ? 'bg-[#2DD4BF]/[0.1] border-[#2DD4BF]/25 text-[#2DD4BF]'
              : 'bg-red-500/[0.1] border-red-500/25 text-red-300'
          }`}
        >
          {bannerMsg.text}
        </div>
      )}

      {/* Parallel Live Generation Monitor (Up to 5 concurrent jobs) */}
      {jobList.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              {runningJobsCount > 0 ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#2DD4BF]" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-[#2DD4BF]" />
              )}
              <span>
                متابعة التوليد المتوازي ({runningJobsCount} / {MAX_PARALLEL_JOBS} أبحاث قيد التشغيل الآن)
              </span>
            </div>
            {jobList.some((j) => j.phase === 'done' || j.phase === 'error') && (
              <button
                type="button"
                onClick={handleClearFinishedJobs}
                className="text-xs font-semibold text-[#94A3B8] hover:text-[#F1F5F9] cursor-pointer"
              >
                إخفاء الأبحاث المنتهية
              </button>
            )}
          </div>

          <div className={`grid gap-4 ${jobList.length === 1 ? 'grid-cols-1' : 'grid-cols-1 xl:grid-cols-2'}`}>
            {jobList.map((job) => {
              const jobRunning = job.phase !== 'done' && job.phase !== 'error';
              const isExpanded = expandedJobs[job.orderId] ?? jobList.length === 1;
              return (
                <div
                  key={job.orderId}
                  className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {job.phase === 'done' ? (
                          <span className="inline-flex items-center gap-1.5 font-bold text-[#2DD4BF]">
                            <CheckCircle2 className="w-4 h-4" />
                            اكتمل التوليد والحفظ
                          </span>
                        ) : job.phase === 'error' ? (
                          <span className="inline-flex items-center gap-1.5 font-bold text-red-300">
                            <AlertTriangle className="w-4 h-4" />
                            توقف مؤقتاً (المكتمل محفوظ)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-bold text-[#2DD4BF]">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            جاري التوليد مباشرة
                          </span>
                        )}
                        {job.activeModel && (
                          <>
                            <span className="text-white/20">·</span>
                            <span dir="ltr" className="font-mono text-[#94A3B8] text-[11px]">
                              {job.activeModel}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-bold text-white truncate">{job.orderTitle}</h3>
                      <p className="text-xs text-[#94A3B8]">{job.message}</p>
                    </div>
                    {!jobRunning && (
                      <button
                        type="button"
                        onClick={() => handleDismissJob(job.orderId)}
                        className="p-1.5 text-[#64748B] hover:text-[#CBD5E1] rounded-md cursor-pointer shrink-0"
                        aria-label="إغلاق بطاقة المتابعة"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* 4 Live Counters */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 border border-white/[0.08] rounded-lg divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-white/[0.06] bg-white/[0.025]">
                    <div className="p-3">
                      <div className="text-[11px] text-[#94A3B8] mb-0.5">الإنجاز</div>
                      <div className="text-xl font-bold text-[#2DD4BF] tabular-nums">{job.percent}%</div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[#94A3B8] mb-0.5">المحاور</div>
                      <div className="text-xl font-bold text-white tabular-nums">
                        {job.completedSections}{' '}
                        <span className="text-xs font-normal text-[#94A3B8]">/ {job.totalSections}</span>
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[#94A3B8] mb-0.5">الكلمات</div>
                      <div className="text-xl font-bold text-white tabular-nums">
                        {job.totalWords.toLocaleString('en-US')}
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="text-[11px] text-[#94A3B8] mb-0.5">الوقت</div>
                      <div dir="ltr" className="text-xl font-bold font-mono text-white tabular-nums text-right">
                        {formatTimer(getJobElapsedSec(job))}
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2 w-full bg-white/[0.04] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        job.phase === 'error' ? 'bg-red-500' : 'bg-[#2DD4BF]'
                      }`}
                      style={{ width: `${job.percent}%` }}
                    />
                  </div>

                  {/* Live Streamed Snippet */}
                  {job.liveSnippet && job.phase === 'generating' && (
                    <div className="p-2.5 bg-white/[0.03] border border-white/[0.08] rounded-lg text-[11px] text-[#CBD5E1] leading-relaxed">
                      <span className="text-[#2DD4BF] font-bold ml-1.5">يكتب الآن:</span>
                      <span>…{job.liveSnippet}</span>
                    </div>
                  )}

                  {/* Collapsible Per-Section Checklist */}
                  {job.sections.length > 0 && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedJobs((prev) => ({ ...prev, [job.orderId]: !isExpanded }))
                        }
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#94A3B8] hover:text-white cursor-pointer"
                      >
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        <span>
                          {isExpanded ? 'إخفاء تفاصيل المحاور' : `عرض تفاصيل المحاور (${job.completedSections}/${job.totalSections})`}
                        </span>
                      </button>

                      {isExpanded && (
                        <div className={`grid grid-cols-1 ${jobList.length === 1 ? 'md:grid-cols-2' : ''} gap-1.5`}>
                          {job.sections.map((s) => (
                            <div
                              key={`${s.subjectIndex}_${s.sectionIndex}`}
                              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                s.state === 'done'
                                  ? 'bg-[#2DD4BF]/[0.08] border-[#2DD4BF]/25 text-white'
                                  : s.state === 'streaming' || s.state === 'saving'
                                    ? 'bg-sky-500/[0.1] border-sky-500/25 text-white'
                                    : s.state === 'error'
                                      ? 'bg-red-500/[0.1] border-red-500/25 text-red-300'
                                      : 'bg-[#111726] border-white/[0.08] text-[#94A3B8]'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {s.state === 'done' ? (
                                  <CheckCircle2 className="w-3 h-3 text-[#2DD4BF] shrink-0" />
                                ) : s.state === 'streaming' || s.state === 'saving' ? (
                                  <RefreshCw className="w-3 h-3 text-sky-300 animate-spin shrink-0" />
                                ) : s.state === 'error' ? (
                                  <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
                                ) : (
                                  <span className="w-3 h-3 rounded-full border border-white/[0.12] shrink-0" />
                                )}
                                <span className="truncate">
                                  {job.totalSections > 8 ? `[${s.subjectLabel}] ` : ''}
                                  {s.sectionIndex + 1}. {s.title}
                                </span>
                              </div>
                              <span className="tabular-nums font-mono shrink-0">
                                {s.wordCount > 0 ? `${s.wordCount} كلمة` : s.state === 'saving' ? 'حفظ...' : s.state === 'streaming' ? 'بدأ...' : 'انتظار'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* PDF Export Progress (only when downloading PDF from admin) */}
      {exportingPdfOrderId && genProgressMsg && (
        <div className="p-4 bg-[#111726] border border-[#2DD4BF]/30 rounded-xl text-xs font-semibold text-[#2DD4BF]">
          {genProgressMsg}
        </div>
      )}

      {/* ORDERS SECTION */}
      {section === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'pending_review', label: 'قيد المراجعة' },
                { id: 'preparing', label: 'جاري الإعداد' },
                { id: 'completed', label: 'مكتملة' },
                { id: 'rejected', label: 'مرفوضة' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterStatus(f.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  filterStatus === f.id
                    ? 'bg-white/[0.08] text-white border-white/20'
                    : 'bg-transparent text-[#94A3B8] border-white/[0.08] hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="bg-[#111726] border border-white/[0.08] rounded-xl overflow-x-auto">
            <table className="w-full text-right text-xs min-w-[920px]">
              <thead className="bg-white/[0.03] border-b border-white/[0.08] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-semibold">الطالب / المدرسة</th>
                  <th className="px-4 py-3 font-semibold">البحث والمادة</th>
                  <th className="px-4 py-3 font-semibold">التحويل</th>
                  <th className="px-4 py-3 font-semibold">الحالة</th>
                  <th className="px-4 py-3 font-semibold">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-[#94A3B8]">
                      لا توجد طلبات مطابقة للفلتر الحالي.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-white/[0.02] align-top">
                      <td className="px-4 py-3.5 space-y-1">
                        <div className="font-bold text-white">{order.studentName}</div>
                        <div className="text-[#94A3B8]">{order.schoolName}</div>
                        <div className="text-[#64748B] tabular-nums">{formatArabicDate(order.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3.5 space-y-1 max-w-xs">
                        <div className="font-semibold text-white leading-snug">{order.primaryTitle}</div>
                        <div className="text-[#94A3B8]">
                          {order.packageType === 'single'
                            ? `مادة واحدة (${order.priceEgp}ج)`
                            : `باكج 4 مواد (${order.priceEgp}ج)`}
                          {order.items?.[0]?.trackLabel ? ` · ${order.items[0].trackLabel}` : ''}
                          {` · ${order.items?.length || 1} مادة · ${order.members?.length || 3} طلاب`}
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailsModal(order)}
                          className="text-[#2DD4BF] hover:underline font-medium cursor-pointer"
                        >
                          عرض تفاصيل البحث والأعضاء
                        </button>
                      </td>
                      <td className="px-4 py-3.5 space-y-1.5">
                        <div className="font-medium text-[#F1F5F9]">
                          {order.paymentMethod === 'vodafone_cash' ? 'فودافون كاش' : 'إنستاباي'}
                        </div>
                        <div dir="ltr" className="font-mono text-[#94A3B8] tabular-nums text-right">
                          {order.senderPhone}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleOpenReceipt(order)}
                          className="inline-flex items-center gap-1 text-[#2DD4BF] hover:underline font-medium cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>صورة الإثبات</span>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 space-y-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap ${
                            order.status === 'completed'
                              ? 'bg-[#2DD4BF]/[0.1] text-[#2DD4BF] border-[#2DD4BF]/25'
                              : order.status === 'pending_review'
                                ? 'bg-[#F59E0B]/[0.1] text-[#FBBF24] border-[#F59E0B]/25'
                                : order.status === 'preparing'
                                  ? 'bg-sky-500/[0.1] text-sky-300 border-sky-500/25'
                                  : 'bg-red-500/[0.1] text-red-300 border-red-500/25'
                          }`}
                        >
                          {statusText(order.status)}
                        </span>
                        {order.hasGenerationAlert && (
                          <div className="inline-flex items-center gap-1 text-red-300 font-medium text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>تنبيه توليد (مخفي عن الطالب)</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {(() => {
                            const rowRunning = isOrderRunning(order.id);
                            const slotsFull = runningJobsCount >= MAX_PARALLEL_JOBS && !rowRunning;
                            return (
                              <button
                                type="button"
                                disabled={rowRunning || slotsFull}
                                onClick={() => handleApproveAndGenerate(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] rounded-md font-semibold cursor-pointer disabled:opacity-50"
                              >
                                {rowRunning ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {rowRunning
                                    ? 'جاري التوليد...'
                                    : slotsFull
                                      ? `ممتلئ (${MAX_PARALLEL_JOBS}/${MAX_PARALLEL_JOBS})`
                                      : order.status === 'pending_review'
                                        ? 'موافقة وتوليد'
                                        : 'إعادة توليد'}
                                </span>
                              </button>
                            );
                          })()}

                          {order.status === 'pending_review' && (
                            <button
                              type="button"
                              onClick={() => void handleReject(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-red-500/25 text-red-300 hover:bg-red-500/10 rounded-md font-semibold cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          )}

                          <label className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-white/[0.12] text-[#CBD5E1] hover:bg-white/[0.06] rounded-md font-semibold cursor-pointer">
                            <FileUp className="w-3.5 h-3.5" />
                            <span>رفع PDF</span>
                            <input
                              type="file"
                              accept="application/pdf"
                              onChange={(e) => void handleUploadCustomPdf(order, e)}
                              className="hidden"
                            />
                          </label>

                          {order.status === 'completed' && order.packageType === 'bundle4' && order.items?.length > 1 ? (
                            order.items.map((it, sIdx) => (
                              <button
                                key={it.subjectId || sIdx}
                                type="button"
                                onClick={() => void handleDownloadPdf(order, sIdx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#2DD4BF]/30 text-[#2DD4BF] hover:bg-[#2DD4BF]/[0.12] rounded-md font-semibold cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>PDF {sIdx + 1}: {it.subjectLabel}</span>
                              </button>
                            ))
                          ) : order.status === 'completed' ? (
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(order)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#2DD4BF]/30 text-[#2DD4BF] hover:bg-[#2DD4BF]/[0.12] rounded-md font-semibold cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تحميل PDF</span>
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* USERS SECTION */}
      {section === 'users' && (
        <div className="bg-[#111726] border border-white/[0.08] rounded-xl overflow-x-auto">
          <table className="w-full text-right text-xs min-w-[640px]">
            <thead className="bg-white/[0.03] border-b border-white/[0.08] text-[#94A3B8]">
              <tr>
                <th className="px-4 py-3 font-semibold">الاسم الكامل</th>
                <th className="px-4 py-3 font-semibold">البريد الإلكتروني / الهاتف</th>
                <th className="px-4 py-3 font-semibold">طريقة التسجيل</th>
                <th className="px-4 py-3 font-semibold">عدد الطلبات</th>
                <th className="px-4 py-3 font-semibold">تاريخ التسجيل</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[#94A3B8]">
                    لا توجد حسابات مطابقة للبحث.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => (
                  <tr key={u.uid} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-semibold text-white">{u.fullName}</td>
                    <td dir="ltr" className="px-4 py-3 text-[#94A3B8] text-right tabular-nums">
                      {u.email || u.phone || '—'}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8]">
                      {u.authProvider === 'google' ? 'Google' : 'رقم الهاتف'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-white tabular-nums">
                      {u.ordersCount || 0}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8] tabular-nums">
                      {formatArabicDate(u.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* SETTINGS SECTION */}
      {section === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl bg-[#111726] border border-white/[0.08] rounded-xl p-6 space-y-6"
        >
          <div>
            <h2 className="text-lg font-bold text-white mb-1">أسعار المادة الواحدة وباكج البكالوريا (4 مواد)</h2>
            <p className="text-xs text-[#94A3B8]">
              تنعكس الأسعار الجديدة فوراً للطلاب في صفحتي طلب المادة الواحدة والباكج، دون التأثير على الطلبات السابقة.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3">
              <div className="text-xs font-bold text-white">سعر المادة الواحدة</div>
              <div>
                <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">السعر الحالي (جنيه)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={pricingForm.singlePrice}
                  onChange={(e) =>
                    setPricingForm((prev) => ({ ...prev, singlePrice: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-3 py-2 text-sm border border-white/[0.12] rounded-lg bg-[#111726] font-mono tabular-nums text-right"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">السعر قبل الخصم (جنيه)</label>
                <input
                  type="number"
                  min={1}
                  max={20000}
                  value={pricingForm.singleOldPrice}
                  onChange={(e) =>
                    setPricingForm((prev) => ({ ...prev, singleOldPrice: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-3 py-2 text-sm border border-white/[0.12] rounded-lg bg-[#111726] font-mono tabular-nums text-right"
                />
              </div>
              {pricingForm.singleOldPrice > pricingForm.singlePrice && (
                <div className="text-[11px] text-[#FBBF24] font-semibold">
                  يظهر للطالب: وفّر {pricingForm.singleOldPrice - pricingForm.singlePrice} جنيه
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3">
              <div className="text-xs font-bold text-white">سعر باكج البكالوريا (4 مواد)</div>
              <div>
                <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">السعر الحالي (جنيه)</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={pricingForm.bundle4Price}
                  onChange={(e) =>
                    setPricingForm((prev) => ({ ...prev, bundle4Price: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-3 py-2 text-sm border border-white/[0.12] rounded-lg bg-[#111726] font-mono tabular-nums text-right"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#94A3B8] mb-1">السعر قبل الخصم (جنيه)</label>
                <input
                  type="number"
                  min={1}
                  max={20000}
                  value={pricingForm.bundle4OldPrice}
                  onChange={(e) =>
                    setPricingForm((prev) => ({ ...prev, bundle4OldPrice: Number(e.target.value) || 0 }))
                  }
                  className="w-full px-3 py-2 text-sm border border-white/[0.12] rounded-lg bg-[#111726] font-mono tabular-nums text-right"
                />
              </div>
              {pricingForm.bundle4OldPrice > pricingForm.bundle4Price && (
                <div className="text-[11px] text-[#FBBF24] font-semibold">
                  يظهر للطالب: وفّر {pricingForm.bundle4OldPrice - pricingForm.bundle4Price} جنيه
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08]">
            <h2 className="text-lg font-bold text-white mb-1">أرقام الدفع واستلام التحويلات</h2>
            <p className="text-xs text-[#94A3B8]">تظهر هذه الأرقام مباشرة للطلاب داخل نموذج الدفع.</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">رقم فودافون كاش</label>
              <input
                type="text"
                dir="ltr"
                value={vodafoneCash}
                onChange={(e) => setVodafoneCash(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg font-mono tabular-nums text-right"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">حساب / رقم إنستاباي</label>
              <input
                type="text"
                dir="ltr"
                value={instapay}
                onChange={(e) => setInstapay(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg font-mono text-right"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-4">
            <div>
              <h2 className="text-lg font-bold text-white mb-1">إعدادات مفتاح التوليد (محمية للأدمن فقط)</h2>
              <p className="text-xs text-[#94A3B8]">
                تُحفظ هذه البيانات في مسار محمي بقواعد أمان Firebase ولا يمكن لأي طالب الوصول إليها أو قراءتها.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">مصدر المفتاح</label>
                <select
                  value={apiConfig.keyTier}
                  onChange={(e) =>
                    setApiConfig((prev) => ({
                      ...prev,
                      keyTier: e.target.value as AdminApiConfig['keyTier'],
                    }))
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#111726]"
                >
                  <option value="server_default">المفتاح الافتراضي على الخادم</option>
                  <option value="free">مفتاح مخصص (مجاني)</option>
                  <option value="paid">مفتاح مخصص (مدفوع)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">النموذج المستخدم</label>
                <select
                  value={apiConfig.modelName || 'gemini-3.5-flash-lite'}
                  onChange={(e) => setApiConfig((prev) => ({ ...prev, modelName: e.target.value }))}
                  className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#111726] text-right"
                >
                  <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (سريع ومناسب للحصة المجانية والمدفوعة)</option>
                  <option value="gemini-helium">gemini-helium (مناسب للمفاتيح المدفوعة ذات الحصة الأعلى)</option>
                </select>
              </div>
            </div>

            {apiConfig.keyTier !== 'server_default' && (
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">مفتاح API المخصص</label>
                <input
                  type="password"
                  dir="ltr"
                  value={apiConfig.apiKey || ''}
                  onChange={(e) => setApiConfig((prev) => ({ ...prev, apiKey: e.target.value }))}
                  placeholder="AIza..."
                  className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg font-mono text-right"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="px-6 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-semibold rounded-lg cursor-pointer disabled:opacity-60"
          >
            {savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
          </button>
        </form>
      )}

      {/* ALERTS SECTION */}
      {section === 'alerts' && (
        <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-10 text-center text-sm text-[#94A3B8]">
              لا توجد تنبيهات أعطال مسجلة. جميع عمليات التوليد تعمل بصورة طبيعية.
            </div>
          ) : (
            alerts.map((alert) => (
              <div
                key={alert.id}
                className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  alert.resolved ? 'bg-white/[0.03] border-white/[0.08]' : 'bg-red-500/[0.1] border-red-500/25'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-bold ${alert.resolved ? 'text-[#94A3B8]' : 'text-red-300'}`}>
                      {alert.code}
                    </span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#CBD5E1] font-medium">{alert.subject}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="font-mono text-[#94A3B8] tabular-nums">{alert.orderId}</span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#94A3B8] tabular-nums">{formatArabicDate(alert.createdAt)}</span>
                  </div>
                  <p className="text-xs text-[#F1F5F9] leading-relaxed">{alert.message}</p>
                </div>
                {!alert.resolved && (
                  <button
                    type="button"
                    onClick={() => void handleResolveAlert(alert.id)}
                    className="px-3.5 py-2 text-xs font-semibold bg-[#111726] border border-white/[0.12] hover:bg-white/[0.08] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    تحديد كمُعالج
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* Receipt Image Preview Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111726] rounded-xl max-w-lg w-full overflow-hidden border border-white/[0.08]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08]">
              <div>
                <h3 className="text-sm font-bold text-white">صورة إثبات التحويل</h3>
                <p className="text-xs text-[#94A3B8] tabular-nums">{receiptModal.order.senderPhone}</p>
              </div>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="p-1.5 text-[#94A3B8] hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-white/[0.03]">
              <img
                src={receiptModal.url}
                alt="إثبات التحويل"
                className="w-full max-h-[70vh] object-contain rounded-lg border border-white/[0.08] bg-[#111726]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Order Details Modal */}
      {detailsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#111726] rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto border border-white/[0.08]">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.08] sticky top-0 bg-[#111726]">
              <h3 className="text-sm font-bold text-white">تفاصيل البحث وأعضاء المجموعة</h3>
              <button
                type="button"
                onClick={() => setDetailsModal(null)}
                className="p-1.5 text-[#94A3B8] hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white/[0.03] p-4 rounded-lg border border-white/[0.08]">
                <div><strong>المدرسة:</strong> {detailsModal.schoolName}</div>
                <div><strong>الإدارة التعليمية:</strong> {detailsModal.educationalAdmin}</div>
                <div><strong>المعلم:</strong> {detailsModal.teacherName || '—'}</div>
                <div><strong>المجموعة:</strong> {detailsModal.groupName || '—'}</div>
                <div><strong>النظام:</strong> {detailsModal.educationSystem === 'languages' ? 'مدارس اللغات' : 'المدارس الحكومية'}</div>
                <div><strong>رقم التحويل:</strong> <span dir="ltr" className="font-mono">{detailsModal.senderPhone}</span></div>
                {detailsModal.items?.[0]?.trackLabel && (
                  <div className="sm:col-span-2">
                    <strong>المسار المعتمد:</strong> {detailsModal.items[0].trackLabel}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-white mb-2">
                  المواد وعناوين الأبحاث والأسئلة الفرعية ({detailsModal.items.length})
                </h4>
                <div className="space-y-3">
                  {detailsModal.items.map((item, i) => {
                    const scopedMembers = getMembersForOrderItem(detailsModal.members, item);
                    return (
                      <div key={i} className="p-3.5 border border-white/[0.08] rounded-lg space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                          <div className="font-bold text-[#2DD4BF]">
                            {i + 1}. {item.subjectLabel}
                          </div>
                          {detailsModal.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => void handleDownloadPdf(detailsModal, i)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-[#2DD4BF]/30 text-[#2DD4BF] hover:bg-[#2DD4BF]/[0.12] rounded-md cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              <span>تحميل PDF المادة</span>
                            </button>
                          )}
                        </div>
                        <div className="font-semibold text-white">{item.researchTitle}</div>
                        <div className="text-[#94A3B8]">{item.mainQuestion}</div>
                        <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                          {scopedMembers.map((m, mIdx) => (
                            <div key={m.id || mIdx} className="bg-white/[0.03] px-2.5 py-1.5 rounded border border-white/[0.06]">
                              <span className="font-bold text-[#F1F5F9]">{mIdx + 1}. {m.name}: </span>
                              <span className="text-[#94A3B8]">{m.subQuestion}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
