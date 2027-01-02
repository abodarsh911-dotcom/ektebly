import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Layers,
  Loader2,
  Lock,
  Pause,
  Play,
  Square,
  Terminal,
  Wallet,
} from 'lucide-react';

type PackageId = 'g1_js' | 'g2_python' | 'g2_js' | 'g2_both';
type TrackId = 'javascript_ar' | 'python_short_ar';
type PaymentMethod = 'vodafone_cash' | 'instapay';
type ChapterStatus = 'pending' | 'running' | 'done' | 'already_done' | 'partial' | 'locked' | 'error';

interface ChapterState {
  index: number;
  chapterId: number;
  trackLabel: string;
  contentId: TrackId;
  status: ChapterStatus;
  solved: number;
  total: number;
}

interface PackageDef {
  id: PackageId;
  label: string;
  grade: string;
  price: number;
  oldPrice?: number;
  chaptersSummary: string;
  icon: React.ElementType;
  tracks: { contentId: TrackId; label: string; startId: number; totalChapters: number }[];
}

const PACKAGES: PackageDef[] = [
  {
    id: 'g1_js',
    label: 'أولى بكالوريا — JavaScript',
    grade: 'أولى بكالوريا',
    price: 35,
    oldPrice: 60,
    chaptersSummary: '42 فصل',
    icon: Code2,
    tracks: [{ contentId: 'javascript_ar', label: 'JS', startId: 90001, totalChapters: 42 }],
  },
  {
    id: 'g2_python',
    label: 'تانية بكالوريا — Python',
    grade: 'تانية بكالوريا',
    price: 25,
    chaptersSummary: '25 فصل',
    icon: Terminal,
    tracks: [{ contentId: 'python_short_ar', label: 'Python', startId: 511001, totalChapters: 25 }],
  },
  {
    id: 'g2_js',
    label: 'تانية بكالوريا — JavaScript',
    grade: 'تانية بكالوريا',
    price: 40,
    chaptersSummary: '54 فصل',
    icon: Code2,
    tracks: [{ contentId: 'javascript_ar', label: 'JS', startId: 90001, totalChapters: 54 }],
  },
  {
    id: 'g2_both',
    label: 'باكج تانية بكالوريا (الاثنين معاً)',
    grade: 'تانية بكالوريا',
    price: 60,
    oldPrice: 65,
    chaptersSummary: 'Python (25) + JS (54)',
    icon: Layers,
    tracks: [
      { contentId: 'python_short_ar', label: 'Python', startId: 511001, totalChapters: 25 },
      { contentId: 'javascript_ar', label: 'JS', startId: 90001, totalChapters: 54 },
    ],
  },
];

const PAYMENT_NUMBERS: Record<PaymentMethod, string> = {
  vodafone_cash: '01278587614',
  instapay: '01278587614',
};

const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;

export function QureoSolver() {
  const [selectedPkgId, setSelectedPkgId] = useState<PackageId>('g1_js');
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');

  // الدفع (بدون رفع إيصال)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('vodafone_cash');
  const [senderPhone, setSenderPhone] = useState('');
  const [copied, setCopied] = useState(false);

  // حالة التشغيل
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [chapters, setChapters] = useState<ChapterState[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number | null>(null);

  const pausedRef = useRef(false);
  const stoppedRef = useRef(false);

  const pkg = PACKAGES.find((p) => p.id === selectedPkgId) || PACKAGES[0];
  const activeWallet = PAYMENT_NUMBERS[paymentMethod];

  const finishedCount = chapters.filter(
    (c) =>
      c.status === 'done' ||
      c.status === 'already_done' ||
      c.status === 'partial' ||
      c.status === 'locked' ||
      c.status === 'error'
  ).length;
  const successCount = chapters.filter((c) => c.status === 'done' || c.status === 'already_done').length;
  const percent = chapters.length > 0 ? Math.round((finishedCount / chapters.length) * 100) : 0;

  const copyNumber = async () => {
    try {
      await navigator.clipboard.writeText(activeWallet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // تجاهل
    }
  };

  const waitIfPaused = async () => {
    while (pausedRef.current && !stoppedRef.current) {
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!studentId.trim() || !password.trim()) {
      setErrorMsg('يرجى إدخال كود الطالب وكلمة المرور.');
      return;
    }

    const cleanPhone = senderPhone.replace(/\s+/g, '');
    if (!EGYPT_PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg('يرجى إدخال رقم الهاتف المحوّل منه بشكل صحيح (11 رقم يبدأ بـ 01).');
      return;
    }

    setLoginLoading(true);
    let token = '';

    try {
      const loginRes = await fetch('/api/qureo/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: studentId.trim(), password: password.trim() }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok || !loginData.ok || !loginData.token) {
        setErrorMsg(loginData.error || 'كود الطالب أو كلمة المرور غير صحيحة.');
        setLoginLoading(false);
        return;
      }
      token = loginData.token;
    } catch {
      setErrorMsg('تعذر الاتصال بالسيرفر، حاول مرة أخرى.');
      setLoginLoading(false);
      return;
    } finally {
      setLoginLoading(false);
    }

    // بناء قائمة الفصول حسب الباقة (مسار واحد أو الاثنين معاً)
    const initial: ChapterState[] = [];
    for (const tr of pkg.tracks) {
      for (let i = 0; i < tr.totalChapters; i++) {
        initial.push({
          index: i + 1,
          chapterId: tr.startId + i,
          trackLabel: tr.label,
          contentId: tr.contentId,
          status: 'pending',
          solved: 0,
          total: 0,
        });
      }
    }

    setChapters(initial);
    setIsRunning(true);
    setIsPaused(false);
    pausedRef.current = false;
    stoppedRef.current = false;

    for (let i = 0; i < initial.length; i++) {
      await waitIfPaused();
      if (stoppedRef.current) break;

      const chap = initial[i];
      setCurrentIdx(i);
      setChapters((prev) =>
        prev.map((c, idx) => (idx === i ? { ...c, status: 'running' } : c))
      );

      try {
        const res = await fetch('/api/qureo/solve-chapter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            contentId: chap.contentId,
            chapterId: chap.chapterId,
          }),
        });
        const data = await res.json();

        const nextStatus: ChapterStatus =
          data.status === 'already_done'
            ? 'already_done'
            : data.status === 'done'
              ? 'done'
              : data.status === 'partial'
                ? 'partial'
                : data.status === 'locked'
                  ? 'locked'
                  : 'error';

        setChapters((prev) =>
          prev.map((c, idx) =>
            idx === i
              ? {
                  ...c,
                  status: nextStatus,
                  solved: Number(data.solved || 0),
                  total: Number(data.total || 0),
                }
              : c
          )
        );
      } catch {
        setChapters((prev) =>
          prev.map((c, idx) => (idx === i ? { ...c, status: 'error' } : c))
        );
      }
    }

    setCurrentIdx(null);
    setIsRunning(false);
    setIsPaused(false);
  };

  const togglePause = () => {
    const next = !isPaused;
    setIsPaused(next);
    pausedRef.current = next;
  };

  const handleStop = () => {
    stoppedRef.current = true;
    pausedRef.current = false;
    setIsPaused(false);
    setIsRunning(false);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header */}
      <section className="bg-[#111726] border border-white/[0.08] rounded-xl p-6 sm:p-8">
        <p className="text-xs font-semibold text-[#2DD4BF] mb-2">
          حل تلقائي مباشر · بدون رفع إيصال تحويل
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">
          حل منصة Qureo التلقائي
        </h1>
        <p className="text-sm text-[#94A3B8] leading-relaxed max-w-2xl">
          اختر الباقة المناسبة، ادخل كود الطالب ورقم التحويل، وتابع حل كل فصل أمامك بشكل مباشر.
        </p>
      </section>

      {/* Main Form */}
      <form
        onSubmit={handleStart}
        className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-7"
      >
        {/* 01. Packages */}
        <div>
          <label className="block text-xs font-semibold text-[#CBD5E1] mb-3">
            01. اختر الباقة
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {PACKAGES.map((p) => {
              const Icon = p.icon;
              const active = selectedPkgId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setSelectedPkgId(p.id)}
                  className={`text-right p-4 rounded-xl border transition-colors flex items-start justify-between gap-3 cursor-pointer disabled:opacity-60 ${
                    active
                      ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                      : 'bg-[#0B0F17] border-white/[0.08] text-white hover:border-[#2DD4BF]/50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2.5 rounded-lg shrink-0 ${
                        active ? 'bg-[#0B0F17]/15' : 'bg-[#2DD4BF]/[0.12] text-[#2DD4BF]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold">{p.label}</div>
                      <div
                        className={`text-xs mt-0.5 ${
                          active ? 'text-[#0B0F17]/80' : 'text-[#94A3B8]'
                        }`}
                      >
                        {p.chaptersSummary}
                      </div>
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <div className="text-lg font-bold tabular-nums">{p.price} ج</div>
                    {p.oldPrice && (
                      <div
                        className={`text-[11px] line-through tabular-nums ${
                          active ? 'text-[#0B0F17]/60' : 'text-[#64748B]'
                        }`}
                      >
                        {p.oldPrice} ج
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 02. Qureo Credentials */}
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-[#CBD5E1]">
            02. بيانات الدخول لمنصة Qureo
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              type="text"
              required
              disabled={isRunning}
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              placeholder="كود الطالب (Student ID)"
              dir="ltr"
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
            />
            <input
              type="password"
              required
              disabled={isRunning}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="كلمة المرور (Password)"
              dir="ltr"
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
            />
          </div>
        </div>

        {/* 03. Payment (NO Receipt Upload) */}
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#CBD5E1] inline-flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#2DD4BF]" />
              <span>03. الدفع (حوّل {pkg.price} جنيه بدون رفع صورة إيصال)</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'vodafone_cash', label: 'فودافون كاش' },
                    { id: 'instapay', label: 'إنستاباي' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setPaymentMethod(m.id)}
                    className={`py-2 px-3 text-xs font-bold rounded-lg border transition-colors cursor-pointer disabled:opacity-60 ${
                      paymentMethod === m.id
                        ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                        : 'bg-[#0B0F17] border-white/[0.12] text-[#CBD5E1]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="p-3 bg-[#0B0F17] border border-white/[0.08] rounded-lg flex items-center justify-between">
                <div>
                  <div className="text-[11px] text-[#94A3B8]">رقم التحويل</div>
                  <div dir="ltr" className="text-base font-bold text-white font-mono tabular-nums">
                    {activeWallet}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={copyNumber}
                  className="px-3 py-1.5 text-xs font-semibold border border-white/[0.12] rounded-lg hover:bg-white/[0.06] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#2DD4BF]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'تم' : 'نسخ'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-end">
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                رقم الهاتف المحوّل منه *
              </label>
              <input
                type="tel"
                required
                disabled={isRunning}
                dir="ltr"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
              />
              <p className="text-[11px] text-[#94A3B8] mt-1.5">
                بعد التحويل أدخل الرقم المحوّل منه فقط ثم اضغط بدء الحل.
              </p>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/[0.1] text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
          <div className="text-sm text-[#94A3B8]">
            المبلغ المستحق:{' '}
            <strong className="text-white tabular-nums">{pkg.price} جنيه</strong>
          </div>

          {!isRunning ? (
            <button
              type="submit"
              disabled={loginLoading}
              className="px-7 py-3 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 disabled:opacity-60"
            >
              {loginLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري التحقق من الدخول...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>تأكيد الدفع وبدء الحل</span>
                </>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={togglePause}
                className="px-5 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                <span>{isPaused ? 'استكمال الحل' : 'إيقاف مؤقت'}</span>
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="px-5 py-2.5 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-xs font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>إيقاف نهائي</span>
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Live Chapter-by-Chapter Progress Panel */}
      {chapters.length > 0 && (
        <section className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white">
                {currentIdx !== null && isRunning
                  ? isPaused
                    ? `⏸ متوقف مؤقتاً عند ${chapters[currentIdx].trackLabel} — فصل ${chapters[currentIdx].index}`
                    : `⏳ جاري حل ${chapters[currentIdx].trackLabel} — فصل ${chapters[currentIdx].index}...`
                  : `تم إنهاء ${finishedCount} من ${chapters.length} فصل (نجح: ${successCount})`}
              </span>
              <span className="font-bold text-[#2DD4BF] tabular-nums">{percent}%</span>
            </div>
            <div className="w-full h-2.5 bg-[#0B0F17] rounded-full overflow-hidden border border-white/[0.06]">
              <div
                className="h-full bg-[#2DD4BF] transition-all duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {chapters.map((ch) => {
              let style = 'bg-[#0B0F17] border-white/[0.08] text-[#64748B]';
              let statusText = 'في الانتظار';
              let Icon: React.ElementType | null = null;

              if (ch.status === 'running') {
                style = 'bg-[#2DD4BF]/[0.12] border-[#2DD4BF] text-[#2DD4BF]';
                statusText = 'جاري الحل...';
                Icon = Loader2;
              } else if (ch.status === 'done' || ch.status === 'already_done') {
                style = 'bg-[#2DD4BF]/[0.08] border-[#2DD4BF]/40 text-white';
                statusText = ch.status === 'already_done' ? 'محلول مسبقاً' : `مكتمل (${ch.solved}/${ch.total})`;
                Icon = CheckCircle2;
              } else if (ch.status === 'partial') {
                style = 'bg-[#F59E0B]/[0.1] border-[#F59E0B]/40 text-[#FDE68A]';
                statusText = `جزئي (${ch.solved}/${ch.total})`;
                Icon = AlertCircle;
              } else if (ch.status === 'locked') {
                style = 'bg-white/[0.03] border-white/[0.1] text-[#94A3B8]';
                statusText = 'مقفول';
                Icon = Lock;
              } else if (ch.status === 'error') {
                style = 'bg-red-500/[0.1] border-red-500/30 text-red-300';
                statusText = 'خطأ';
                Icon = AlertCircle;
              }

              return (
                <div
                  key={`${ch.contentId}_${ch.chapterId}`}
                  className={`p-3 rounded-lg border transition-all flex flex-col gap-1 ${style}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold">
                      {ch.trackLabel} · {ch.index}
                    </span>
                    {Icon && (
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          ch.status === 'running' ? 'animate-spin' : ''
                        } ${ch.status === 'done' || ch.status === 'already_done' ? 'text-[#2DD4BF]' : ''}`}
                      />
                    )}
                  </div>
                  <span className="text-[11px] opacity-90 truncate">{statusText}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
