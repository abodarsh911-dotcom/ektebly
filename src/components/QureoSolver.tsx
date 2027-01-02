import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Landmark,
  Layers,
  Loader2,
  Lock,
  Pause,
  Play,
  Square,
  Terminal,
} from 'lucide-react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../lib/firebase';

type PackageId = 'g1_js' | 'g2_js' | 'g2_python' | 'g2_spx' | 'g2_all';
type TrackId = 'javascript_ar' | 'python_short_ar';
type ChapterStatus = 'pending' | 'running' | 'done' | 'already_done' | 'partial' | 'locked' | 'error';

interface ItemState {
  index: number;
  id: number;
  label: string;
  trackLabel: string;
  contentId: TrackId;
  status: ChapterStatus;
  solved: number;
  total: number;
}

interface PackageDef {
  id: PackageId;
  label: string;
  price: number;
  oldPrice?: number;
  summary: string;
  icon: React.ElementType;
  usesQureo: boolean;
  usesSpx: boolean;
}

const PACKAGES: PackageDef[] = [
  {
    id: 'g1_js',
    label: 'أولى بكالوريا — JavaScript',
    price: 35,
    oldPrice: 60,
    summary: '42 فصل على منصة Qureo',
    icon: Code2,
    usesQureo: true,
    usesSpx: false,
  },
  {
    id: 'g2_python',
    label: 'تانية بكالوريا — Python',
    price: 25,
    summary: '25 فصل على منصة Qureo',
    icon: Terminal,
    usesQureo: true,
    usesSpx: false,
  },
  {
    id: 'g2_js',
    label: 'تانية بكالوريا — JavaScript',
    price: 40,
    summary: '54 فصل على منصة Qureo',
    icon: Code2,
    usesQureo: true,
    usesSpx: false,
  },
  {
    id: 'g2_spx',
    label: 'تانية بكالوريا — الثقافة المالية (SPX)',
    price: 40,
    summary: 'الدروس والمراجعات (عبر متصفح الطالب)',
    icon: Landmark,
    usesQureo: false,
    usesSpx: true,
  },
  {
    id: 'g2_all',
    label: 'باكج تانية بكالوريا الكامل (الثلاثة معاً)',
    price: 80,
    oldPrice: 105,
    summary: 'Python (25) + JS (54) + الثقافة المالية',
    icon: Layers,
    usesQureo: true,
    usesSpx: true,
  },
];

const SPX_SCRIPT = `(async () => {
  const BASE = location.origin;
  const SUBJECT = 7;
  const cookieMatch = document.cookie.match(/learning_token=([^;]+)/);
  const token = cookieMatch ? cookieMatch[1] : (localStorage.getItem('token') || localStorage.getItem('learning_token') || '');
  const headers = {
    'accept': 'application/json, text/plain, */*',
    'content-type': 'application/json',
    ...(token ? { 'authorization': 'Bearer ' + token } : {})
  };
  console.log('جاري جلب منهج الثقافة المالية (SPX)...');
  const curRes = await fetch(BASE + '/api/v1/subjects/' + SUBJECT + '/curriculum', { headers, credentials: 'include' });
  if (!curRes.ok) { alert('تأكد إنك مسجل دخول على منصة SPX الأول!'); return; }
  const curData = await curRes.json();
  const items = [];
  for (const unit of (curData.data || [])) {
    for (const it of (unit.items || [])) {
      if (!it.is_completed) items.push(it);
    }
  }
  if (!items.length) { alert('كل الدروس محلولة بالفعل!'); return; }
  let done = 0;
  for (const item of items) {
    try {
      if (item.item_type === 'chapter') {
        const dRes = await fetch(BASE + '/api/v1/chapters/' + item.id + '/blocks', { headers, credentials: 'include' });
        if (dRes.ok) {
          const dJson = await dRes.json();
          const blocks = dJson.data?.blocks || [];
          const cleared = new Set(dJson.data?.chapter?.cleared_block_ids || []);
          for (const q of blocks.filter((b) => b.type === 'question')) {
            if (cleared.has(q.id)) continue;
            for (const opt of (q.options || [])) {
              const ansRes = await fetch(BASE + '/api/v1/chapters/' + item.id + '/answer', {
                method: 'POST', headers, credentials: 'include',
                body: JSON.stringify({ block_id: q.id, selected_option_id: opt.id, hint_used: 0 })
              });
              if (ansRes.ok) {
                const ansData = (await ansRes.json()).data || {};
                if (ansData.is_correct) break;
                if (ansData.correct_option_id) {
                  await fetch(BASE + '/api/v1/chapters/' + item.id + '/answer', {
                    method: 'POST', headers, credentials: 'include',
                    body: JSON.stringify({ block_id: q.id, selected_option_id: ansData.correct_option_id, hint_used: 0 })
                  });
                  break;
                }
              }
            }
          }
          await fetch(BASE + '/api/v1/chapters/' + item.id + '/complete', { method: 'POST', headers, credentials: 'include', body: '{}' });
        }
      } else if (item.item_type === 'review') {
        await fetch(BASE + '/api/v1/reviews/' + item.id + '/complete', { method: 'POST', headers, credentials: 'include', body: '{}' });
      }
      done++;
      console.log('(' + done + '/' + items.length + ') تم: ' + (item.title || item.id));
    } catch (e) { console.error(e); }
  }
  alert('تم إنهاء ' + done + ' عنصر! اعمل Refresh للصفحة.');
})();`;

export function QureoSolver() {
  const [selectedPkgId, setSelectedPkgId] = useState<PackageId>('g2_all');
  const [activationCode, setActivationCode] = useState('');
  const [studentId, setStudentId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [loadingStep, setLoadingStep] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [items, setItems] = useState<ItemState[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number | null>(null);

  const [showSpxPanel, setShowSpxPanel] = useState(false);
  const [copiedSpx, setCopiedSpx] = useState(false);

  const pausedRef = useRef(false);
  const stoppedRef = useRef(false);

  const pkg = PACKAGES.find((p) => p.id === selectedPkgId) || PACKAGES[0];

  const finishedCount = items.filter(
    (c) =>
      c.status === 'done' ||
      c.status === 'already_done' ||
      c.status === 'partial' ||
      c.status === 'locked' ||
      c.status === 'error'
  ).length;
  const successCount = items.filter((c) => c.status === 'done' || c.status === 'already_done').length;
  const percent = items.length > 0 ? Math.round((finishedCount / items.length) * 100) : 0;

  const waitIfPaused = async () => {
    while (pausedRef.current && !stoppedRef.current) {
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  const handleCopySpx = async () => {
    try {
      await navigator.clipboard.writeText(SPX_SCRIPT);
      setCopiedSpx(true);
      setTimeout(() => setCopiedSpx(false), 2500);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي، حدد الكود وانسخه يدوياً.');
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setShowSpxPanel(false);

    const cleanCode = activationCode.trim().toUpperCase();
    if (!cleanCode) {
      setErrorMsg('يرجى إدخال كود التفعيل.');
      return;
    }
    if (pkg.usesQureo && (!studentId.trim() || !password.trim())) {
      setErrorMsg('يرجى إدخال كود الطالب وكلمة المرور لمنصة Qureo.');
      return;
    }

    // 1. التحقق من كود التفعيل وتفعيله مباشرةً من Firestore
    setLoadingStep('جاري التحقق من كود التفعيل...');
    try {
      const codeRef = doc(db, 'activation_codes', cleanCode);
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(codeRef);
        if (!snap.exists()) {
          throw new Error('كود التفعيل غير صحيح أو غير موجود.');
        }
        const data = snap.data() || {};
        if (data.used) {
          throw new Error('هذا الكود تم استخدامه مسبقاً.');
        }
        if (data.packageId !== selectedPkgId) {
          throw new Error('هذا الكود مخصص لباقة مختلفة، يرجى اختيار الباقة المطابقة للكود.');
        }
        transaction.update(codeRef, {
          used: true,
          usedByStudentId: studentId.trim() || 'SPX_BROWSER',
          usedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر التحقق من الكود حالياً، حاول مرة أخرى.'
      );
      setLoadingStep('');
      return;
    }

    // إظهار لوحة SPX (السكريبت) لو الباقة فيها الثقافة المالية
    if (pkg.usesSpx) {
      setShowSpxPanel(true);
    }

    // لو الباقة SPX فقط، نكتفي بإظهار لوحة السكريبت
    if (!pkg.usesQureo) {
      setLoadingStep('');
      return;
    }

    let qureoToken = '';
    const queue: ItemState[] = [];

    // 2. تسجيل دخول Qureo
    setLoadingStep('جاري تسجيل الدخول لمنصة Qureo...');
    try {
      const res = await fetch('/api/qureo/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentId: studentId.trim(), password: password.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.token) {
        setErrorMsg(data.error || 'بيانات الدخول غير صحيحة لمنصة Qureo.');
        setLoadingStep('');
        return;
      }
      qureoToken = data.token;
    } catch {
      setErrorMsg('تعذر الاتصال بمنصة Qureo.');
      setLoadingStep('');
      return;
    }

    if (pkg.id === 'g1_js') {
      for (let i = 0; i < 42; i++) {
        queue.push({ index: i + 1, id: 90001 + i, label: `JS · ${i + 1}`, trackLabel: 'JS', contentId: 'javascript_ar', status: 'pending', solved: 0, total: 0 });
      }
    } else if (pkg.id === 'g2_python' || pkg.id === 'g2_all') {
      for (let i = 0; i < 25; i++) {
        queue.push({ index: i + 1, id: 511001 + i, label: `Python · ${i + 1}`, trackLabel: 'Python', contentId: 'python_short_ar', status: 'pending', solved: 0, total: 0 });
      }
    }
    if (pkg.id === 'g2_js' || pkg.id === 'g2_all') {
      for (let i = 0; i < 54; i++) {
        queue.push({ index: i + 1, id: 90001 + i, label: `JS · ${i + 1}`, trackLabel: 'JS', contentId: 'javascript_ar', status: 'pending', solved: 0, total: 0 });
      }
    }

    setLoadingStep('');
    setItems(queue);
    setIsRunning(true);
    setIsPaused(false);
    pausedRef.current = false;
    stoppedRef.current = false;

    for (let i = 0; i < queue.length; i++) {
      await waitIfPaused();
      if (stoppedRef.current) break;

      const cur = queue[i];
      setCurrentIdx(i);
      setItems((prev) => prev.map((c, idx) => (idx === i ? { ...c, status: 'running' } : c)));

      try {
        const res = await fetch('/api/qureo/solve-chapter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: qureoToken,
            contentId: cur.contentId,
            chapterId: cur.id,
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
        setItems((prev) =>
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
        setItems((prev) => prev.map((c, idx) => (idx === i ? { ...c, status: 'error' } : c)));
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
          نظام أكواد التفعيل · Qureo & SPX
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-white mb-2">
          حل منصات البرمجة والثقافة المالية
        </h1>
        <p className="text-sm text-[#94A3B8] leading-relaxed max-w-2xl">
          اختر الباقة، أدخل كود التفعيل وبيانات الطالب، وتابع حل كل فصل أو اختبار قدامك بشكل مباشر.
        </p>
      </section>

      {/* Form */}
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
                    p.id === 'g2_all' ? 'sm:col-span-2' : ''
                  } ${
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
                        {p.summary}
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

        {/* 02. Activation Code */}
        <div>
          <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5 inline-flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-[#2DD4BF]" />
            <span>02. كود التفعيل *</span>
          </label>
          <input
            type="text"
            required
            disabled={isRunning}
            value={activationCode}
            onChange={(e) => setActivationCode(e.target.value)}
            placeholder="EKTEB-XXXX-XXXXXX"
            dir="ltr"
            className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-center tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
          />
        </div>

        {/* 03. Student Credentials (required for Qureo) */}
        {pkg.usesQureo && (
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              03. بيانات الدخول للطالب (Qureo)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="text"
                required={pkg.usesQureo}
                disabled={isRunning}
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="كود الطالب (Student ID)"
                dir="ltr"
                className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
              />
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required={pkg.usesQureo}
                  disabled={isRunning}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة المرور (Password)"
                  dir="ltr"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg text-right focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF] disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#2DD4BF] transition-colors cursor-pointer"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/[0.1] text-xs text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/[0.06]">
          <div className="text-sm text-[#94A3B8]">
            سعر الباقة: <strong className="text-white tabular-nums">{pkg.price} جنيه</strong>
          </div>

          {!isRunning ? (
            <button
              type="submit"
              disabled={Boolean(loadingStep)}
              className="px-7 py-3 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-2 disabled:opacity-60"
            >
              {loadingStep ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{loadingStep}</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>تفعيل الكود وبدء الحل</span>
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

      {/* SPX Browser Script Panel */}
      {showSpxPanel && (
        <section className="bg-[#111726] border border-[#2DD4BF]/40 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-[#2DD4BF]">
            <Bookmark className="w-5 h-5 shrink-0" />
            <h2 className="text-base font-bold text-white">
              تم تفعيل الكود — خطوات حل الثقافة المالية (SPX)
            </h2>
          </div>

          <ol className="text-xs text-[#CBD5E1] space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              افتح منصة SPX وسجّل دخولك بحسابك:{' '}
              <a
                href="https://egy.app.spx-learning-square.com"
                target="_blank"
                rel="noreferrer"
                className="text-[#2DD4BF] hover:underline inline-flex items-center gap-1"
              >
                <span>egy.app.spx-learning-square.com</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </li>
            <li>اضغط <kbd className="px-1.5 py-0.5 bg-[#0B0F17] border border-white/15 rounded font-mono">F12</kbd> وافتح تبويب <strong>Console</strong>.</li>
            <li>اضغط الزر بالأسفل لنسخ كود الحل، والصقه في الـ Console ثم اضغط <strong>Enter</strong>.</li>
          </ol>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCopySpx}
              className="px-5 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer"
            >
              {copiedSpx ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedSpx ? 'تم نسخ الكود بنجاح!' : 'نسخ كود حل SPX'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Live Progress (Qureo) */}
      {items.length > 0 && (
        <section className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-white">
                {currentIdx !== null && isRunning
                  ? isPaused
                    ? `⏸ متوقف مؤقتاً عند ${items[currentIdx].label}`
                    : `⏳ جاري حل ${items[currentIdx].label}...`
                  : `تم إنهاء ${finishedCount} من ${items.length} (نجح: ${successCount})`}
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

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
            {items.map((ch) => {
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
                  key={`${ch.contentId}_${ch.id}`}
                  className={`p-3 rounded-lg border transition-all flex flex-col gap-1 ${style}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-bold truncate">{ch.label}</span>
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
