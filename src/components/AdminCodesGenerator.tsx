import React, { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Sparkles } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';

type PackageCodeId = 'g1_js' | 'g2_js' | 'g2_python' | 'g2_spx' | 'g2_all';

const PACKAGE_OPTIONS: { id: PackageCodeId; label: string; prefix: string }[] = [
  { id: 'g1_js', label: 'أولى بكالوريا — JavaScript (42 فصل)', prefix: 'G1JS' },
  { id: 'g2_js', label: 'تانية بكالوريا — JavaScript (54 فصل)', prefix: 'G2JS' },
  { id: 'g2_python', label: 'تانية بكالوريا — Python (25 فصل)', prefix: 'G2PY' },
  { id: 'g2_spx', label: 'تانية بكالوريا — الثقافة المالية (SPX)', prefix: 'G2SPX' },
  { id: 'g2_all', label: 'باكج تانية بكالوريا (JS + Python + SPX)', prefix: 'G2ALL' },
];

function generateRandomCode(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `EKTEB-${prefix}-${part}`;
}

export function AdminCodesGenerator() {
  const [packageId, setPackageId] = useState<PackageCodeId>('g1_js');
  const [count, setCount] = useState<number>(10);
  const [loading, setLoading] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedSingle, setCopiedSingle] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCopiedAll(false);

    const safeCount = Math.max(1, Math.min(100, Number(count) || 1));
    const selectedPkg = PACKAGE_OPTIONS.find((p) => p.id === packageId) || PACKAGE_OPTIONS[0];

    setLoading(true);
    try {
      const batch = writeBatch(db);
      const newCodes: string[] = [];
      const seen = new Set<string>();

      while (newCodes.length < safeCount) {
        const code = generateRandomCode(selectedPkg.prefix);
        if (seen.has(code)) continue;
        seen.add(code);
        newCodes.push(code);

        const ref = doc(db, 'activation_codes', code);
        batch.set(ref, {
          packageId: selectedPkg.id,
          used: false,
          usedByStudentId: null,
          usedAt: null,
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setGeneratedCodes(newCodes);
    } catch (err) {
      setError(
        err instanceof Error
          ? `فشل حفظ الأكواد في Firestore: ${err.message}`
          : 'تعذر توليد الأكواد، تأكد من صلاحيات Firestore.'
      );
    } finally {
      setLoading(false);
    }
  };

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(generatedCodes.join('\n'));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      // تجاهل
    }
  };

  const copyOne = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedSingle(code);
      setTimeout(() => setCopiedSingle(null), 1500);
    } catch {
      // تجاهل
    }
  };

  return (
    <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-5">
      <div className="flex items-center gap-2.5 border-b border-white/[0.06] pb-3">
        <div className="p-2 rounded-lg bg-[#2DD4BF]/[0.12] text-[#2DD4BF]">
          <KeyRound className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-white">توليد أكواد التفعيل (Qureo & SPX)</h2>
          <p className="text-xs text-[#94A3B8]">
            تُحفظ الأكواد تلقائياً في مجموعة <code className="text-[#2DD4BF]">activation_codes</code> في Firestore.
          </p>
        </div>
      </div>

      <form onSubmit={handleGenerate} className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
        <div className="sm:col-span-6">
          <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">اختر الباقة</label>
          <select
            value={packageId}
            onChange={(e) => setPackageId(e.target.value as PackageCodeId)}
            className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
          >
            {PACKAGE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">عدد الأكواد</label>
          <input
            type="number"
            min={1}
            max={100}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 text-sm bg-[#0B0F17] text-white border border-white/[0.12] rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
          />
        </div>

        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={loading}
            className="w-full px-4 py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري التوليد...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>توليد وحفظ</span>
              </>
            )}
          </button>
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/[0.1] text-xs text-red-300">
          {error}
        </div>
      )}

      {generatedCodes.length > 0 && (
        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#2DD4BF]">
              تم توليد وحفظ {generatedCodes.length} كود بنجاح:
            </span>
            <button
              type="button"
              onClick={copyAll}
              className="px-3 py-1.5 text-xs font-semibold border border-white/[0.12] bg-[#0B0F17] hover:bg-white/[0.06] text-white rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedAll ? <Check className="w-3.5 h-3.5 text-[#2DD4BF]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedAll ? 'تم نسخ الكل' : 'نسخ جميع الأكواد'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-1">
            {generatedCodes.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => copyOne(code)}
                className="px-3 py-2 bg-[#0B0F17] border border-white/[0.08] hover:border-[#2DD4BF]/50 rounded-lg flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
              >
                <span dir="ltr" className="text-xs font-mono font-bold text-white">
                  {code}
                </span>
                {copiedSingle === code ? (
                  <Check className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
