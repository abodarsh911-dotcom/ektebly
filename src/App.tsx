import { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Code2, FileText, FileUp, Layers, PackageCheck, ShieldCheck } from 'lucide-react';
import { AdminCodesGenerator } from './components/AdminCodesGenerator';
import { AdminPanel } from './components/AdminPanel';
import { Celebration2027 } from './components/Celebration2027';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { MyOrders } from './components/MyOrders';
import { ActiveTab, Navbar } from './components/Navbar';
import { OrderBuilder } from './components/OrderBuilder';
import { QureoSolver } from './components/QureoSolver';
import Session2Page from './components/Session2Page';
import { WhatsAppButton } from './components/WhatsAppButton';
import { auth, googleProvider } from './lib/firebase';
import {
  checkIsAdmin,
  ensureUserProfile,
  fetchPricingSettings,
} from './services/firestoreService';
import { DEFAULT_PRICING_SETTINGS, PricingSettings } from './types';

interface PhoneSessionUser {
  uid: string;
  fullName: string;
  phone: string;
  isAdmin?: boolean;
}

const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;
const phoneToInternalEmail = (phone: string) => `${phone}@phone.ektebly.app`;
const isInternalPhoneEmail = (email?: string | null) =>
  Boolean(email && email.endsWith('@phone.ektebly.app'));
const extractPhoneFromEmail = (email?: string | null) =>
  email && isInternalPhoneEmail(email) ? email.replace('@phone.ektebly.app', '') : '';

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [phoneUser, setPhoneUser] = useState<PhoneSessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab | 'solver'>('single');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pricingSettings, setPricingSettings] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const phoneAdminRef = useRef(false);

  useEffect(() => {
    phoneAdminRef.current = Boolean(phoneUser?.isAdmin);
  }, [phoneUser]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        const isPhoneEmail = isInternalPhoneEmail(user.email);
        const extractedPhone = extractPhoneFromEmail(user.email);
        try {
          await ensureUserProfile({
            uid: user.uid,
            fullName:
              user.displayName ||
              (isPhoneEmail ? extractedPhone : user.email?.split('@')[0]) ||
              'طالب جديد',
            email: isPhoneEmail ? undefined : user.email || undefined,
            phone: isPhoneEmail ? extractedPhone : undefined,
            authProvider: isPhoneEmail ? 'phone' : 'google',
          });
        } catch {
          // Profile creation deferred if network is offline momentarily
        }
        const [adminStatus, livePricing] = await Promise.all([
          checkIsAdmin(user.uid, user.email, user.emailVerified),
          fetchPricingSettings(),
        ]);
        setIsAdmin(adminStatus || phoneAdminRef.current);
        setPricingSettings(livePricing);
      } else if (!phoneAdminRef.current) {
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
      setPhoneUser(null);
      setActiveTab('single');
    } catch {
      setAuthError('تعذر إتمام تسجيل الدخول بحساب Google. يرجى المحاولة مجدداً.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePhoneAuth = async (
    mode: 'login' | 'register',
    payload: { fullName?: string; phone: string; password: string }
  ) => {
    setAuthLoading(true);
    setAuthError('');
    const cleanPhone = payload.phone.trim().replace(/\s+/g, '');
    const cleanName = (payload.fullName || '').trim();
    const password = payload.password;

    if (!EGYPT_PHONE_REGEX.test(cleanPhone)) {
      setAuthError('يرجى إدخال رقم هاتف مصري صحيح يبدأ بـ 010 أو 011 أو 012 أو 015 ومكون من 11 رقم.');
      setAuthLoading(false);
      return;
    }
    if (mode === 'register') {
      const normalizedName = cleanName.replace(/\s+/g, ' ').trim();
      const nameParts = normalizedName.split(' ').filter(Boolean);
      const onlyLettersRegex = /^[\u0600-\u06FFa-zA-Z\s]+$/;

      if (
        !onlyLettersRegex.test(normalizedName) ||
        nameParts.length < 3 ||
        nameParts.some((p) => p.length < 2)
      ) {
        setAuthError('يرجى إدخال الاسم ثلاثياً بالحروف فقط وبدون أرقام (مثال: أحمد محمد حسن).');
        setAuthLoading(false);
        return;
      }
    }
    if (mode === 'register') {
      const hasLetter = /[a-zA-Z\u0600-\u06FF]/.test(password);
      const hasNumber = /\d/.test(password);

      if (password.length < 8 || !hasLetter || !hasNumber) {
        setAuthError('كلمة المرور يجب أن لا تقل عن 8 خانات، وتحتوي على حروف وأرقام معاً.');
        setAuthLoading(false);
        return;
      }
    } else if (password.length < 6) {
      setAuthError('كلمة المرور غير صحيحة.');
      setAuthLoading(false);
      return;
    }

    const internalEmail = phoneToInternalEmail(cleanPhone);

    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, internalEmail, password);
        try {
          await updateProfile(cred.user, { displayName: cleanName });
        } catch {
          // Ignore display name update error
        }
        try {
          await ensureUserProfile({
            uid: cred.user.uid,
            fullName: cleanName,
            phone: cleanPhone,
            authProvider: 'phone',
          });
        } catch {
          // Deferred to auth listener
        }
        setPhoneUser({
          uid: cred.user.uid,
          fullName: cleanName,
          phone: cleanPhone,
          isAdmin: false,
        });
      } else {
        const cred = await signInWithEmailAndPassword(auth, internalEmail, password);
        setPhoneUser({
          uid: cred.user.uid,
          fullName: cred.user.displayName || cleanPhone,
          phone: cleanPhone,
          isAdmin: false,
        });
      }
      setActiveTab('single');
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        setAuthError('هذا الرقم مسجل بالفعل، يمكنك تسجيل الدخول مباشرة.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('رقم الهاتف أو كلمة المرور غير صحيحة.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError('تمت محاولات كثيرة، يرجى الانتظار قليلاً والمحاولة مرة أخرى.');
      } else {
        setAuthError('تعذر إتمام العملية حالياً، يرجى المحاولة مرة أخرى.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      if (firebaseUser) {
        await signOut(auth);
      }
    } catch {
      // Ignore sign out error
    }
    setPhoneUser(null);
    setIsAdmin(false);
    setActiveTab('single');
  };

  const isAuthenticated = Boolean(firebaseUser || phoneUser);
  const displayName =
    firebaseUser?.displayName ||
    phoneUser?.fullName ||
    (isInternalPhoneEmail(firebaseUser?.email)
      ? extractPhoneFromEmail(firebaseUser?.email)
      : firebaseUser?.email?.split('@')[0]) ||
    'طالب';
  const contact = isInternalPhoneEmail(firebaseUser?.email)
    ? extractPhoneFromEmail(firebaseUser?.email)
    : firebaseUser?.email || phoneUser?.phone || '';
  const activeUid = firebaseUser?.uid || phoneUser?.uid || '';

  const mobileTabs: Array<{ id: ActiveTab | 'solver'; label: string; icon: typeof FileText }> = [
    { id: 'single', label: 'مادة', icon: FileText },
    { id: 'bundle4', label: 'البكالوريا', icon: Layers },
    { id: 'solver', label: 'المنصات', icon: Code2 },
    { id: 'session2', label: 'جلسة 2', icon: FileUp },
    { id: 'orders', label: 'طلباتي', icon: PackageCheck },
    ...(isAdmin ? [{ id: 'admin' as ActiveTab, label: 'التحكم', icon: ShieldCheck }] : []),
  ];

  if (!authReady) {
    return (
      <div dir="rtl" className="min-h-screen bg-[#0B0F17] flex items-center justify-center">
        <div className="text-sm font-semibold text-[#94A3B8]">جاري تجهيز المنصة...</div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div dir="rtl" className="min-h-screen bg-[#0B0F17] text-[#F1F5F9] flex flex-col">
        {!isAuthenticated ? (
          <LoginScreen
            onGoogleSignIn={handleGoogleSignIn}
            onPhoneAuth={handlePhoneAuth}
            isLoading={authLoading}
            errorMsg={authError}
          />
        ) : (
          <>
            <Navbar
              activeTab={activeTab === 'solver' ? 'single' : activeTab}
              onChangeTab={(tab) => {
                if (tab === 'admin' && !isAdmin) return;
                setActiveTab(tab);
              }}
              userName={displayName}
              isAdmin={isAdmin}
              onSignOut={() => void handleSignOut()}
            />

            {/* زر سريع لحل المنصات (Qureo & SPX) ظاهر على الكمبيوتر والموبايل */}
            <div className="max-w-7xl w-full mx-auto px-4 sm:px-8 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111726]/80 border border-white/[0.08] rounded-xl px-4 py-2.5">
                <span className="text-xs sm:text-sm text-[#CBD5E1] font-semibold">
                  جديد: حل تلقائي لمنصة <span className="text-[#2DD4BF]">Qureo</span> و <span className="text-[#2DD4BF]">الثقافة المالية (SPX)</span> بكود التفعيل
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab(activeTab === 'solver' ? 'single' : 'solver');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                    activeTab === 'solver'
                      ? 'bg-white/[0.08] text-white border border-white/[0.15]'
                      : 'bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>{activeTab === 'solver' ? 'العودة للطلبات' : 'افتح حل المنصات'}</span>
                </button>
              </div>
            </div>

            <main className="flex-1 pb-24 md:pb-20">
              {activeTab === 'single' && (
                <OrderBuilder
                  packageType="single"
                  pricingSettings={pricingSettings}
                  userName={displayName}
                  userContact={contact}
                  canWriteCloud={Boolean(firebaseUser)}
                  onRequireGoogleSync={() => void handleGoogleSignIn()}
                  onOrderSubmitted={() => setActiveTab('orders')}
                />
              )}

              {activeTab === 'bundle4' && (
                <OrderBuilder
                  packageType="bundle4"
                  pricingSettings={pricingSettings}
                  userName={displayName}
                  userContact={contact}
                  canWriteCloud={Boolean(firebaseUser)}
                  onRequireGoogleSync={() => void handleGoogleSignIn()}
                  onOrderSubmitted={() => setActiveTab('orders')}
                />
              )}

              {activeTab === 'solver' && <QureoSolver />}

              {activeTab === 'session2' && (
                <Session2Page
                  currentUser={{
                    uid: activeUid,
                    fullName: displayName,
                    phone: isInternalPhoneEmail(firebaseUser?.email)
                      ? extractPhoneFromEmail(firebaseUser?.email)
                      : phoneUser?.phone || '',
                  }}
                />
              )}

              {activeTab === 'orders' && (
                <MyOrders
                  uid={activeUid}
                  canWriteCloud={Boolean(firebaseUser)}
                  onRequireGoogleSync={() => void handleGoogleSignIn()}
                  onStartNewOrder={() => setActiveTab('single')}
                />
              )}

              {activeTab === 'admin' && isAdmin && (
                <div className="space-y-8">
                  <div className="max-w-7xl mx-auto px-4 sm:px-8 pt-6">
                    <AdminCodesGenerator />
                  </div>
                  <AdminPanel
                    pricingSettings={pricingSettings}
                    onPricingUpdated={setPricingSettings}
                    hasCloudAuth={Boolean(firebaseUser)}
                    onRequireGoogleSync={() => void handleGoogleSignIn()}
                  />
                </div>
              )}
            </main>

            <footer className="border-t border-white/[0.08] bg-[#111726]/60 pb-20 md:pb-0">
              <div className="max-w-7xl mx-auto px-4 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                <span>اكتب لي — منصة أبحاث البكالوريا المصرية</span>
                <span className="font-mono tabular-nums">الدعم الفني المباشر: 01278587614</span>
              </div>
            </footer>

            {/* Mobile Bottom Navigation Bar */}
            <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#111726]/95 backdrop-blur-md border-t border-white/[0.1] px-2 py-2">
              <div className="flex items-center justify-around gap-1">
                {mobileTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        if (tab.id === 'admin' && !isAdmin) return;
                        setActiveTab(tab.id);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`flex-1 flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                        isActive
                          ? 'text-[#2DD4BF] bg-[#2DD4BF]/10'
                          : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>
          </>
        )}

        {/* Floating WhatsApp Support Button across ALL pages */}
        <WhatsAppButton />

        {/* New Year 2027 Celebration Component */}
        <Celebration2027 />
      </div>
    </ErrorBoundary>
  );
}
