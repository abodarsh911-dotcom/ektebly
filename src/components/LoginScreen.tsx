import React, { useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Phone, User } from 'lucide-react';

interface LoginScreenProps {
  onGoogleSignIn: () => Promise<void>;
  onPhoneAuth: (mode: 'login' | 'register', payload: { fullName?: string; phone: string; password: string }) => Promise<void>;
  isLoading: boolean;
  errorMsg: string;
}

export function LoginScreen({ onGoogleSignIn, onPhoneAuth, isLoading, errorMsg }: LoginScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    const normalizedPhone = phone.replace(/\s+/g, '');
    const normalizedName = fullName.replace(/\s+/g, ' ').trim();

    if (mode === 'register') {
      const nameParts = normalizedName.split(' ').filter(Boolean);
      const onlyLettersRegex = /^[\u0600-\u06FFa-zA-Z\s]+$/;

      if (
        !onlyLettersRegex.test(normalizedName) ||
        nameParts.length < 3 ||
        nameParts.some((p) => p.length < 2)
      ) {
        setLocalError('يرجى إدخال الاسم ثلاثياً بالحروف فقط وبدون أرقام (مثال: أحمد محمد حسن).');
        return;
      }
    }

    if (!/^01[0125]\d{8}$/.test(normalizedPhone)) {
      setLocalError('يرجى إدخال رقم هاتف مصري صحيح مكون من 11 رقماً ويبدأ بـ 010 أو 011 أو 012 أو 015.');
      return;
    }

    if (mode === 'register') {
      const hasLetter = /[a-zA-Z\u0600-\u06FF]/.test(password);
      const hasNumber = /\d/.test(password);

      if (password.length < 8 || !hasLetter || !hasNumber) {
        setLocalError('كلمة المرور يجب ألا تقل عن 8 خانات، وتحتوي على حروف وأرقام معاً.');
        return;
      }
    } else if (password.length < 6) {
      setLocalError('كلمة المرور غير صحيحة.');
      return;
    }

    await onPhoneAuth(mode, { fullName: normalizedName, phone: normalizedPhone, password });
  };

  const displayError = localError || errorMsg;

  return (
    <div dir="rtl" className="min-h-screen bg-[#0B0F17] grid grid-cols-1 lg:grid-cols-2 items-stretch">
      {/* Form Column */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-[#111726] border-l border-white/[0.08]">
        <div className="flex items-center justify-between gap-3">
          <span className="text-2xl font-extrabold tracking-tight text-white font-[var(--font-display)]">
            اكتب لي
          </span>
          <span className="text-xs text-[#94A3B8]">منصة أبحاث البكالوريا المصرية</span>
        </div>

        <div className="w-full max-w-md mx-auto py-10">
          <h1 className="text-3xl font-extrabold text-white leading-snug mb-3">
            {mode === 'login' ? 'تسجيل الدخول إلى حسابك' : 'إنشاء حساب طالب جديد'}
          </h1>
          <p className="text-sm text-[#94A3B8] leading-relaxed mb-7">
            سجّل دخولك للوصول إلى باقات الأبحاث الطلابية، متابعة طلباتك، وتحميل ملفات الـ PDF المنسقة وفق استمارات وزارة التربية والتعليم.
          </p>

          {/* Segmented Mode Control */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-white/[0.03] border border-white/[0.08] rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setLocalError('');
              }}
              className={`py-2 text-sm font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#2DD4BF] text-[#0B0F17]'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setLocalError('');
              }}
              className={`py-2 text-sm font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#2DD4BF] text-[#0B0F17]'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              إنشاء حساب
            </button>
          </div>

          {/* Primary Google Sign-In */}
          <button
            type="button"
            disabled={isLoading}
            onClick={onGoogleSignIn}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-white rounded-lg text-sm font-semibold transition-colors mb-5 cursor-pointer disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>المتابعة السريعة بحساب Google</span>
          </button>

          <div className="relative flex items-center justify-center my-5">
            <div className="w-full border-t border-white/[0.08]" />
            <span className="bg-[#111726] px-3 text-xs text-[#94A3B8] whitespace-nowrap shrink-0 absolute">
              أو برقم الهاتف وكلمة المرور
            </span>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-[#94A3B8] mb-1.5">
                  الاسم الثلاثي (مطلوب بدون أرقام)
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => {
                      const cleanVal = e.target.value.replace(/[^\u0600-\u06FFa-zA-Z\s]/g, '');
                      setFullName(cleanVal);
                      if (localError) setLocalError('');
                    }}
                    placeholder="مثال: أحمد محمد حسن"
                    className="w-full pr-10 pl-3 py-2.5 text-sm border border-white/[0.1] rounded-lg bg-[#0B0F17] text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#94A3B8] mb-1.5">
                رقم الهاتف
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="tel"
                  required
                  dir="ltr"
                  maxLength={11}
                  inputMode="numeric"
                  pattern="^01[0125][0-9]{8}$"
                  value={phone}
                  onChange={(e) => {
                    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 11);
                    setPhone(digitsOnly);
                    if (localError) setLocalError('');
                  }}
                  placeholder="01XXXXXXXXX"
                  className="w-full pr-10 pl-3 py-2.5 text-sm border border-white/[0.1] rounded-lg bg-[#0B0F17] text-[#F1F5F9] placeholder:text-[#64748B] text-right font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#94A3B8] mb-1.5">
                كلمة المرور {mode === 'register' && <span className="text-[11px] font-normal">(8 خانات: حروف وأرقام)</span>}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#94A3B8] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (localError) setLocalError('');
                  }}
                  placeholder="••••••••"
                  className="w-full pr-10 pl-10 py-2.5 text-sm border border-white/[0.1] rounded-lg bg-[#0B0F17] text-[#F1F5F9] placeholder:text-[#64748B] text-right focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-white cursor-pointer"
                  aria-label="إظهار أو إخفاء كلمة المرور"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {displayError && (
              <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-lg text-xs text-red-300 leading-relaxed">
                {displayError}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{mode === 'login' ? 'دخول' : 'إنشاء الحساب والمتابعة'}</span>
              <ArrowLeft className="w-4 h-4" />
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8] border-t border-white/[0.08] pt-4">
          <span>حفظ سحابي آمن لجميع الطلبات والملفات</span>
          <span className="font-mono">اكتب لي © 2026</span>
        </div>
      </div>

      {/* Editorial Visual Column */}
      <div className="hidden lg:block relative overflow-hidden bg-[#0B0F17]">
        {!heroImgFailed ? (
          <img
            src="/src/assets/images/login_academic_hero_1798518772020.jpg"
            alt="مكتب دراسي هادئ لطلاب البكالوريا المصرية في القاهرة"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="w-full h-full object-cover opacity-80"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#2DD4BF]/20 via-[#111726] to-[#0B0F17]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17]/95 via-[#0B0F17]/55 to-[#0B0F17]/20 flex flex-col justify-end p-12 text-white">
          <div className="max-w-md">
            <p className="text-xs text-[#2DD4BF] font-semibold mb-3">
              المدارس الحكومية · مدارس اللغات · جميع الشعب
            </p>
            <h2 className="text-3xl font-extrabold leading-snug mb-3">
              أبحاث البكالوريا المصرية بمنهجية مرتبة واستمارات رسمية جاهزة
            </h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              من 5500 إلى 6000 كلمة منسقة بعناية في 20 إلى 30 صفحة، مرفقة باستمارة العمل الجماعي واستمارات العمل الفردي لكل طالب بصيغة PDF جاهزة للتسليم.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
