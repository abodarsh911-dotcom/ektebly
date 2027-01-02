import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Check,
  Copy,
  Cpu,
  FileImage,
  Lightbulb,
  Lock,
  Palette,
  Plus,
  Stethoscope,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BACCALAUREATE_TRACKS,
  EDUCATION_SYSTEM_CATALOG,
  findSubjectById,
  getFirstForeignLanguageOptions,
  getLanguageDirection,
  getLanguageDisplayName,
  getTrackElectiveOptions,
  resolveTrackSubjects,
} from '../data/curriculum';
import { getTopicsForOrderSubject, ResearchTopic } from '../data/researchTopics';
import {
  createResearchOrder,
  fetchPaymentSettings,
} from '../services/firestoreService';
import {
  BaccalaureateTrackId,
  EducationSystem,
  PackageType,
  PaymentMethod,
  PaymentSettings,
  PRICING_TIERS,
  PricingSettings,
  ResearchMember,
  ResearchOrderItem,
  SubjectDefinition,
} from '../types';

interface OrderBuilderProps {
  packageType: PackageType;
  pricingSettings: PricingSettings;
  userName: string;
  userContact: string;
  canWriteCloud: boolean;
  onRequireGoogleSync: () => void;
  onOrderSubmitted: () => void;
}

const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;

function makeEmptyMember(index: number): ResearchMember {
  return { id: `m_${Date.now()}_${index}`, name: '', subQuestion: '' };
}

const TRACK_ICON_MAP: Record<BaccalaureateTrackId, React.ElementType> = {
  medicine: Stethoscope,
  engineering: Cpu,
  business: Briefcase,
  arts: Palette,
};

export function OrderBuilder({
  packageType,
  pricingSettings,
  userName,
  userContact,
  canWriteCloud,
  onRequireGoogleSync,
  onOrderSubmitted,
}: OrderBuilderProps) {
  const tier = PRICING_TIERS[packageType];
  const isBundle = packageType === 'bundle4';
  const effectivePrice = isBundle ? pricingSettings.bundle4Price : pricingSettings.singlePrice;
  const effectiveOldPrice = isBundle
    ? Math.max(pricingSettings.bundle4OldPrice, effectivePrice)
    : Math.max(pricingSettings.singleOldPrice, effectivePrice);

  const [educationSystem, setEducationSystem] = useState<EducationSystem>('governmental');

  // Single-subject state (unchanged)
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [subjectDetails, setSubjectDetails] = useState<
    Record<string, { title: string; mainQuestion: string }>
  >({});

  // Bundle 4-subject Track state
  const [selectedTrackId, setSelectedTrackId] = useState<BaccalaureateTrackId | null>(null);
  const [firstForeignLangId, setFirstForeignLangId] = useState<string>('lang_en');
  const [electiveSubjectId, setElectiveSubjectId] = useState<string>('');
  const [activeBundleTab, setActiveBundleTab] = useState<number>(0);
  // Independent per-subject sub-questions map: subjectId -> { [memberId]: string }
  const [subjectSubQuestions, setSubjectSubQuestions] = useState<
    Record<string, Record<string, string>>
  >({});

  // Shared fields
  const [schoolName, setSchoolName] = useState('');
  const [educationalAdmin, setEducationalAdmin] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');

  // Mandatory minimum 3 members, expandable up to 5
  const [members, setMembers] = useState<ResearchMember[]>([
    makeEmptyMember(1),
    makeEmptyMember(2),
    makeEmptyMember(3),
  ]);

  // Payment state
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>({
    vodafoneCash: '01278587614',
    instapay: '01278587614',
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('vodafone_cash');
  const [senderPhone, setSenderPhone] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string>('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Suggest sub-questions state (keyed by subjectId for independent bundle operation)
  const [suggestLoadingId, setSuggestLoadingId] = useState<string | null>(null);
  const [suggestMsgs, setSuggestMsgs] = useState<Record<string, string>>({});
  const [suggestErrors, setSuggestErrors] = useState<Record<string, string>>({});
  const [presetSelectedMap, setPresetSelectedMap] = useState<Record<string, boolean>>({});

  // Submit state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [bannerFailed, setBannerFailed] = useState(false);

  useEffect(() => {
    setSelectedSubjectIds([]);
    setSubjectDetails({});
    setSubjectSubQuestions({});
    setSelectedTrackId(null);
    setFirstForeignLangId('lang_en');
    setElectiveSubjectId('');
    setActiveBundleTab(0);
    setSubmitError('');
    setSuggestMsgs({});
    setSuggestErrors({});
    setPresetSelectedMap({});
  }, [packageType, educationSystem]);

  useEffect(() => {
    void fetchPaymentSettings().then((s) => setPaymentSettings(s));
  }, []);

  const selectedTrack = useMemo(
    () => BACCALAUREATE_TRACKS.find((t) => t.id === selectedTrackId) || null,
    [selectedTrackId]
  );

  const firstForeignLangOptions = useMemo(
    () => getFirstForeignLanguageOptions(educationSystem),
    [educationSystem]
  );

  const electiveOptions = useMemo(() => {
    if (!selectedTrack) return [];
    return getTrackElectiveOptions(selectedTrack, educationSystem, firstForeignLangId);
  }, [selectedTrack, educationSystem, firstForeignLangId]);

  // Keep electiveSubjectId valid when track / first foreign language / education system changes
  useEffect(() => {
    if (!selectedTrack || electiveOptions.length === 0) return;
    if (!electiveOptions.some((o) => o.id === electiveSubjectId)) {
      setElectiveSubjectId(electiveOptions[0].id);
    }
  }, [selectedTrack, electiveOptions, electiveSubjectId]);

  const bundleSubjects: SubjectDefinition[] = useMemo(() => {
    if (!isBundle || !selectedTrackId) return [];
    return resolveTrackSubjects(
      selectedTrackId,
      educationSystem,
      firstForeignLangId,
      electiveSubjectId
    );
  }, [isBundle, selectedTrackId, educationSystem, firstForeignLangId, electiveSubjectId]);

  const primarySubjectObj = useMemo(() => {
    if (selectedSubjectIds.length === 0) return undefined;
    return findSubjectById(educationSystem, selectedSubjectIds[0]);
  }, [educationSystem, selectedSubjectIds]);

  const primaryTitle = primarySubjectObj ? (subjectDetails[primarySubjectObj.id]?.title || '').trim() : '';
  const normalizedSenderPhone = senderPhone.replace(/\s+/g, '');

  const isSingleSuggestUnlocked =
    Boolean(primarySubjectObj) &&
    primaryTitle.length >= 4 &&
    Boolean(receiptFile) &&
    EGYPT_PHONE_REGEX.test(normalizedSenderPhone);

  const isBundleSubjectSuggestUnlocked = (subId: string) => {
    const title = (subjectDetails[subId]?.title || '').trim();
    return (
      title.length >= 4 &&
      Boolean(receiptFile) &&
      EGYPT_PHONE_REGEX.test(normalizedSenderPhone)
    );
  };

  const isBundleSubjectComplete = (sub: SubjectDefinition) => {
    const title = (subjectDetails[sub.id]?.title || '').trim();
    const mq = (subjectDetails[sub.id]?.mainQuestion || '').trim();
    if (title.length < 4 || mq.length < 4) return false;
    return members.every((m) => (subjectSubQuestions[sub.id]?.[m.id] || '').trim().length >= 4);
  };

  const toggleSingleSubject = (subjectId: string) => {
    setSubmitError('');
    setSelectedSubjectIds([subjectId]);
  };

  const handleSelectTrack = (trackId: BaccalaureateTrackId) => {
    setSelectedTrackId(trackId);
    setActiveBundleTab(0);
    setSubmitError('');
    const track = BACCALAUREATE_TRACKS.find((t) => t.id === trackId);
    if (track) {
      const opts = getTrackElectiveOptions(track, educationSystem, firstForeignLangId);
      setElectiveSubjectId(opts[0]?.id || '');
    }
  };

  const updateSubjectField = (subjectId: string, field: 'title' | 'mainQuestion', value: string) => {
    setSubjectDetails((prev) => ({
      ...prev,
      [subjectId]: {
        title: prev[subjectId]?.title || '',
        mainQuestion: prev[subjectId]?.mainQuestion || '',
        [field]: value,
      },
    }));
  };

  const updateBundleSubQuestion = (subjectId: string, memberId: string, value: string) => {
    setSubjectSubQuestions((prev) => ({
      ...prev,
      [subjectId]: {
        ...(prev[subjectId] || {}),
        [memberId]: value,
      },
    }));
  };

  const applyPresetTopic = (sub: SubjectDefinition, topic: ResearchTopic) => {
    setSubjectDetails((prev) => ({
      ...prev,
      [sub.id]: {
        title: topic.title,
        mainQuestion: topic.mainQuestion,
      },
    }));

    if (isBundle) {
      setSubjectSubQuestions((prev) => {
        const nextMap: Record<string, string> = { ...(prev[sub.id] || {}) };
        members.forEach((m, idx) => {
          if (topic.subQuestions[idx]) {
            nextMap[m.id] = topic.subQuestions[idx];
          }
        });
        return { ...prev, [sub.id]: nextMap };
      });
    } else {
      setMembers((prev) =>
        prev.map((m, idx) => ({
          ...m,
          subQuestion: topic.subQuestions[idx] || m.subQuestion,
        }))
      );
    }

    setPresetSelectedMap((prev) => ({ ...prev, [sub.id]: true }));
    setSuggestErrors((prev) => ({ ...prev, [sub.id]: '' }));
    setSuggestMsgs((prev) => ({
      ...prev,
      [sub.id]: `تم تعبئة العنوان والسؤال الرئيسي والأسئلة الفرعية لموضوع: "${topic.title}".${
        topic.alert ? ` (تنبيه: ${topic.alert})` : ''
      }`,
    }));
  };

  const addMember = () => {
    if (members.length >= 5) return;
    setMembers((prev) => [...prev, makeEmptyMember(prev.length + 1)]);
  };

  const removeMember = (id: string) => {
    if (members.length <= 3) return;
    setMembers((prev) => prev.filter((m) => m.id !== id));
  };

  const updateMember = (id: string, field: 'name' | 'subQuestion', value: string) => {
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, [field]: value } : m)));
  };

  const handleReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSubmitError('يرجى اختيار صورة صالحة لإثبات التحويل.');
      return;
    }
    setSubmitError('');

    // Copy the image bytes into memory IMMEDIATELY while the Google Photos URI is still alive!
    try {
      const buffer = await file.arrayBuffer();
      const localFile = new File([buffer], file.name || 'receipt.jpg', {
        type: file.type || 'image/jpeg',
      });
      setReceiptFile(localFile);
      const previewUrl = URL.createObjectURL(localFile);
      setReceiptPreview(previewUrl);
    } catch {
      // Fallback to classic FileReader if arrayBuffer fails
      setReceiptFile(file);
      const reader = new FileReader();
      reader.onload = () => setReceiptPreview(String(reader.result || ''));
      reader.readAsDataURL(file);
    }
  };

  const copyValue = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Ignore clipboard failure silently
    }
  };

  // Suggest sub-questions for a specific subject (works identically for single or any bundle tab)
  const handleSuggestForSubject = async (sub: SubjectDefinition) => {
    const title = (subjectDetails[sub.id]?.title || '').trim();
    const mq = (subjectDetails[sub.id]?.mainQuestion || '').trim();
    const unlocked = isBundle ? isBundleSubjectSuggestUnlocked(sub.id) : isSingleSuggestUnlocked;
    if (!unlocked) return;

    setSuggestLoadingId(sub.id);
    setSuggestErrors((prev) => ({ ...prev, [sub.id]: '' }));
    setSuggestMsgs((prev) => ({ ...prev, [sub.id]: '' }));

    try {
      const response = await fetch('/api/research/suggest-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          researchTitle: title,
          mainQuestion: mq,
          subjectLabel: sub.label,
          educationSystem,
          language: sub.language,
          count: members.length,
          senderPhone: normalizedSenderPhone,
          hasReceipt: Boolean(receiptFile),
        }),
      });
      const data = (await response.json()) as { ok: boolean; questions?: string[]; error?: string };
      const suggestedQuestions = data.questions;
      if (!data.ok || !Array.isArray(suggestedQuestions) || suggestedQuestions.length === 0) {
        setSuggestErrors((prev) => ({
          ...prev,
          [sub.id]: data.error || 'تعذر تجهيز الاقتراحات حالياً، يمكنك كتابة الأسئلة يدوياً.',
        }));
        return;
      }

      if (isBundle) {
        setSubjectSubQuestions((prev) => {
          const nextMap: Record<string, string> = { ...(prev[sub.id] || {}) };
          members.forEach((m, idx) => {
            if (suggestedQuestions[idx]) {
              nextMap[m.id] = suggestedQuestions[idx];
            }
          });
          return { ...prev, [sub.id]: nextMap };
        });
      } else {
        setMembers((prev) =>
          prev.map((m, idx) => ({
            ...m,
            subQuestion: suggestedQuestions[idx] || m.subQuestion,
          }))
        );
      }

      setSuggestMsgs((prev) => ({
        ...prev,
        [sub.id]: `تم اقتراح ${suggestedQuestions.length} أسئلة فرعية مرتبطة بعنوان "${sub.label}" وبنفس لغة المادة.`,
      }));
    } catch {
      setSuggestErrors((prev) => ({
        ...prev,
        [sub.id]: 'تعذر الاتصال بالخدمة حالياً، يمكنك كتابة الأسئلة الفرعية يدوياً.',
      }));
    } finally {
      setSuggestLoadingId(null);
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!canWriteCloud) {
      setSubmitError('لحفظ طلبك سحابياً ورفع إثبات الدفع بشكل دائم، يرجى تأكيد الدخول بحساب Google أولاً.');
      return;
    }

    if (schoolName.trim().length < 2 || educationalAdmin.trim().length < 2) {
      setSubmitError('يرجى إدخال اسم المدرسة والإدارة التعليمية.');
      return;
    }

    for (let i = 0; i < members.length; i++) {
      if (members[i].name.trim().length < 2) {
        setSubmitError(`يرجى إدخال اسم الطالب رقم ${i + 1}.`);
        return;
      }
    }

    let items: ResearchOrderItem[] = [];
    let finalMembers: ResearchMember[] = [];

    if (isBundle) {
      if (!selectedTrack || bundleSubjects.length !== 4) {
        setSubmitError('يرجى اختيار أحد المسارات الأربعة المعتمدة أولاً.');
        return;
      }

      for (let sIdx = 0; sIdx < bundleSubjects.length; sIdx++) {
        const sub = bundleSubjects[sIdx];
        const title = (subjectDetails[sub.id]?.title || '').trim();
        const mq = (subjectDetails[sub.id]?.mainQuestion || '').trim();
        if (title.length < 4 || mq.length < 4) {
          setActiveBundleTab(sIdx);
          setSubmitError(`يرجى إدخال عنوان البحث والسؤال البحثي الرئيسي لمادة (${sub.label}).`);
          return;
        }
        const subQuestionsForMembers: string[] = [];
        for (let mIdx = 0; mIdx < members.length; mIdx++) {
          const sq = (subjectSubQuestions[sub.id]?.[members[mIdx].id] || '').trim();
          if (sq.length < 4) {
            setActiveBundleTab(sIdx);
            setSubmitError(
              `يرجى إدخال السؤال الفرعي للطالب (${members[mIdx].name || mIdx + 1}) في مادة (${sub.label}).`
            );
            return;
          }
          subQuestionsForMembers.push(sq);
        }
        items.push({
          subjectId: sub.id,
          subjectLabel: sub.label,
          language: sub.language,
          researchTitle: title,
          mainQuestion: mq,
          wordCountTarget: 5750,
          trackId: selectedTrack.id,
          trackLabel: selectedTrack.title,
          memberSubQuestions: subQuestionsForMembers,
        });
      }

      finalMembers = members.map((m, idx) => ({
        id: m.id,
        name: m.name.trim(),
        subQuestion: items[0].memberSubQuestions?.[idx] || '',
      }));
    } else {
      if (selectedSubjectIds.length !== 1 || !primarySubjectObj) {
        setSubmitError('يرجى اختيار المادة الدراسية أولاً.');
        return;
      }
      const title = (subjectDetails[primarySubjectObj.id]?.title || '').trim();
      const mq = (subjectDetails[primarySubjectObj.id]?.mainQuestion || '').trim();
      if (title.length < 4 || mq.length < 4) {
        setSubmitError(`يرجى إدخال عنوان البحث والسؤال البحثي الرئيسي لمادة (${primarySubjectObj.label}).`);
        return;
      }
      for (let i = 0; i < members.length; i++) {
        if (members[i].subQuestion.trim().length < 4) {
          setSubmitError(
            `يرجى إدخال السؤال الفرعي المسند للطالب رقم ${i + 1} (أو استخدام زر اقتراح الأسئلة بعد رفع إثبات الدفع).`
          );
          return;
        }
      }
      items = [
        {
          subjectId: primarySubjectObj.id,
          subjectLabel: primarySubjectObj.label,
          language: primarySubjectObj.language,
          researchTitle: title,
          mainQuestion: mq,
          wordCountTarget: 5750,
        },
      ];
      finalMembers = members.map((m) => ({
        id: m.id,
        name: m.name.trim(),
        subQuestion: m.subQuestion.trim(),
      }));
    }

    if (!EGYPT_PHONE_REGEX.test(normalizedSenderPhone)) {
      setSubmitError('يرجى إدخال رقم الهاتف المحوّل منه بشكل صحيح.');
      return;
    }

    if (!receiptFile) {
      setSubmitError('يرجى رفع صورة إثبات التحويل (Screenshot) قبل إرسال الطلب.');
      return;
    }

    setSubmitting(true);
    try {
      await createResearchOrder(
        {
          ownerId: '', // Overwritten with verified auth.currentUser.uid inside service
          studentName: userName || finalMembers[0].name,
          studentContact: userContact,
          packageType,
          priceEgp: effectivePrice,
          originalPriceEgp: effectiveOldPrice,
          educationSystem,
          schoolName: schoolName.trim(),
          educationalAdmin: educationalAdmin.trim(),
          teacherName: teacherName.trim() || undefined,
          groupName: groupName.trim() || undefined,
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          paymentMethod,
          senderPhone: normalizedSenderPhone,
          subjectsCount: tier.subjectsCount,
          primaryTitle: items[0].researchTitle,
          primarySubject: items[0].subjectLabel,
          primaryLanguage: items[0].language,
          items,
          members: finalMembers,
        },
        receiptFile
      );
      onOrderSubmitted();
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'تعذر إرسال الطلب، يرجى المحاولة مجدداً.');
    } finally {
      setSubmitting(false);
    }
  };

  const bannerSrc =
    packageType === 'single'
      ? '/src/assets/images/single_subject_banner_1798518771869.jpg'
      : '/src/assets/images/bundle_package_banner_1798518771990.jpg';

  const activeWalletNumber =
    paymentMethod === 'vodafone_cash' ? paymentSettings.vodafoneCash : paymentSettings.instapay;

  const activeBundleSubject = bundleSubjects[activeBundleTab] || bundleSubjects[0];

  return (
    <form onSubmit={handleSubmitOrder} className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
      {/* Editorial Hero Strip */}
      <section className="grid grid-cols-1 md:grid-cols-12 items-stretch bg-[#111726] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold text-[#2DD4BF] mb-2">
              البكالوريا المصرية · 5500 إلى 6000 كلمة · 25 إلى 30 صفحة PDF
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-white leading-snug mb-3">
              {tier.title}
            </h1>
            <p className="text-sm text-[#94A3B8] leading-relaxed max-w-xl">
              {tier.subtitle}. يتضمن كل بحث استمارة العمل الجماعي واستمارات العمل الفردي لكل طالب جاهزة للتسليم المباشر.
            </p>
          </div>
          <div className="flex flex-wrap items-baseline gap-3 mt-6 pt-5 border-t border-white/[0.06]">
            <span className="text-3xl font-bold text-white tabular-nums">
              {effectivePrice} جنيه
            </span>
            {effectiveOldPrice > effectivePrice && (
              <>
                <span className="text-base text-[#64748B] line-through tabular-nums">
                  {effectiveOldPrice} جنيه
                </span>
                <span className="text-xs text-[#FBBF24] font-semibold">
                  وفّر {effectiveOldPrice - effectivePrice} جنيه
                </span>
              </>
            )}
          </div>
        </div>
        <div className="md:col-span-5 relative min-h-[190px] bg-white/[0.04]">
          {!bannerFailed ? (
            <img
              src={bannerSrc}
              alt={tier.title}
              referrerPolicy="no-referrer"
              onError={() => setBannerFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#2DD4BF]/20 to-[#111726]" />
          )}
        </div>
      </section>

      {!canWriteCloud && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[#F59E0B]/[0.1] border border-[#F59E0B]/30 rounded-xl">
          <p className="text-sm text-[#FDE68A] leading-relaxed">
            لربط طلبك وملف إثبات التحويل بحسابك السحابي الدائم، يرجى تأكيد الدخول بحساب Google قبل الإرسال.
          </p>
          <button
            type="button"
            onClick={onRequireGoogleSync}
            className="px-4 py-2 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            ربط حساب Google
          </button>
        </div>
      )}

      {/* Step 1: Education System & Subject (single) OR 4 Official Tracks (bundle4) */}
      <section className="space-y-5">
        <div className="border-b border-white/[0.08] pb-3 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-white">
              {isBundle
                ? '01. النظام التعليمي واختيار المسار المعتمد'
                : '01. النظام التعليمي واختيار المادة'}
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              {isBundle
                ? 'اختر نظام التعليم ثم أحد المسارات الأربعة المعتمدة لتظهر موادك الأربع تلقائياً بلغة كل مادة.'
                : 'يُكتب كل بحث تلقائياً بلغة المادة المحددة وفق تقسيم المدارس الحكومية أو مدارس اللغات.'}
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-white/[0.04] rounded-lg self-start sm:self-auto">
            {(['governmental', 'languages'] as EducationSystem[]).map((sys) => (
              <button
                key={sys}
                type="button"
                onClick={() => setEducationSystem(sys)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  educationSystem === sys
                    ? 'bg-[#2DD4BF] text-[#0B0F17]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {EDUCATION_SYSTEM_CATALOG[sys].label}
              </button>
            ))}
          </div>
        </div>

        {!isBundle ? (
          <div className="space-y-6">
            {EDUCATION_SYSTEM_CATALOG[educationSystem].groups.map((group) => (
              <div key={group.id}>
                <h3 className="text-sm font-bold text-[#F1F5F9] mb-3">{group.title}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {group.subjects.map((sub) => {
                    const selected = selectedSubjectIds.includes(sub.id);
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => toggleSingleSubject(sub.id)}
                        dir={sub.direction}
                        className={`text-start px-3.5 py-3 rounded-lg border text-sm font-medium transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          selected
                            ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                            : 'bg-[#111726] border-white/[0.08] text-[#F1F5F9] hover:border-[#2DD4BF]/50'
                        }`}
                      >
                        <span className="truncate">{sub.label}</span>
                        {selected && <Check className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-5">
            {/* 4 Official Track Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {BACCALAUREATE_TRACKS.map((track) => {
                const Icon = TRACK_ICON_MAP[track.id];
                const selected = selectedTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => handleSelectTrack(track.id)}
                    className={`text-right p-5 rounded-xl border transition-colors flex items-start gap-4 cursor-pointer ${
                      selected
                        ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                        : 'bg-[#111726] border-white/[0.08] text-[#F1F5F9] hover:border-[#2DD4BF]/50'
                    }`}
                  >
                    <div
                      className={`p-2.5 rounded-lg shrink-0 ${
                        selected ? 'bg-[#0B0F17]/15 text-[#0B0F17]' : 'bg-[#2DD4BF]/[0.1] text-[#2DD4BF]'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-base font-bold">{track.title}</span>
                        {selected && <Check className="w-4 h-4 shrink-0" />}
                      </div>
                      <p
                        className={`text-xs leading-relaxed ${
                          selected ? 'text-[#0B0F17]/80' : 'text-[#94A3B8]'
                        }`}
                      >
                        {track.shortDesc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Track Dropdown Options + Auto-Resolved 4 Subjects */}
            {selectedTrack && (
              <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                      اختر اللغة الأجنبية الأولى
                    </label>
                    <select
                      value={firstForeignLangId}
                      onChange={(e) => {
                        setFirstForeignLangId(e.target.value);
                        setActiveBundleTab(0);
                      }}
                      className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#111726] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                    >
                      {firstForeignLangOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                      {selectedTrack.electiveLabel}
                    </label>
                    <select
                      value={electiveSubjectId}
                      onChange={(e) => {
                        setElectiveSubjectId(e.target.value);
                        setActiveBundleTab(0);
                      }}
                      className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#111726] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                    >
                      {electiveOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label} ({getLanguageDisplayName(opt.language)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#94A3B8] mb-2.5">
                    مواد {selectedTrack.title} المعتمدة ({EDUCATION_SYSTEM_CATALOG[educationSystem].label}):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {bundleSubjects.map((sub, idx) => (
                      <div
                        key={sub.id}
                        dir={sub.direction}
                        className="px-3.5 py-3 rounded-lg border border-[#2DD4BF]/25 bg-[#2DD4BF]/[0.07] flex flex-col gap-1"
                      >
                        <div className="text-[11px] font-semibold text-[#2DD4BF]">
                          {idx + 1}. {getLanguageDisplayName(sub.language)}
                        </div>
                        <div className="text-sm font-bold text-white truncate">
                          {sub.label}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Step 2: Shared School Info (+ Single Title/Question OR Shared Member Names for Bundle) */}
      <section className="space-y-5">
        <div className="border-b border-white/[0.08] pb-3">
          <h2 className="text-xl font-bold text-white">
            {isBundle
              ? '02. البيانات المشتركة للباكج وأسماء أعضاء المجموعة'
              : '02. بيانات المدرسة والمشروع البحثي'}
          </h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            {isBundle
              ? 'تُكتب هذه البيانات مرة واحدة فقط لجميع الأبحاث الأربعة. حقلا التاريخ يظهران للمتابعة ويُطبعان فارغين تماماً داخل كل ملف PDF.'
              : 'الحقول المطلوبة مميزة بعلامة (*). حقلا تاريخ بدء المشروع وموعد التسليم يظهران هنا للمتابعة، ويُطبعان فارغين تماماً داخل ملف الـ PDF النهائي.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6">
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">اسم المدرسة *</label>
            <input
              type="text"
              required
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              placeholder="مثال: مدرسة النصر الثانوية بنين"
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">الإدارة التعليمية *</label>
            <input
              type="text"
              required
              value={educationalAdmin}
              onChange={(e) => setEducationalAdmin(e.target.value)}
              placeholder="مثال: إدارة شرق القاهرة التعليمية"
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">اسم المعلم (اختياري)</label>
            <input
              type="text"
              value={teacherName}
              onChange={(e) => setTeacherName(e.target.value)}
              placeholder="أ. ..."
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">اسم المجموعة البحثية (اختياري)</label>
            <input
              type="text"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              placeholder="مثال: مجموعة الرواد"
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
              تاريخ بدء المشروع <span className="text-[#64748B] font-normal">(يُطبع فارغاً في PDF)</span>
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
              موعد التسليم <span className="text-[#64748B] font-normal">(يُطبع فارغاً في PDF)</span>
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
            />
          </div>
        </div>

        {/* Single-subject Title & Main Question */}
        {!isBundle && selectedSubjectIds.length > 0 && primarySubjectObj && (
          <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <span className="text-sm font-bold text-white">{primarySubjectObj.label}</span>
              <span className="text-xs text-[#94A3B8]">
                لغة الكتابة: {getLanguageDisplayName(primarySubjectObj.language)}
              </span>
            </div>

            {/* اختيار من الموضوعات المعتمدة */}
            {(() => {
              const presetTopics = getTopicsForOrderSubject(
                educationSystem,
                primarySubjectObj.label,
                primarySubjectObj.id
              );
              if (presetTopics.length === 0) return null;

              return (
                <div className="p-3.5 rounded-xl border border-[#2DD4BF]/25 bg-[#2DD4BF]/[0.06] space-y-2">
                  <label className="block text-xs font-bold text-[#2DD4BF]">
                    اختر من الموضوعات المعتمدة لمادة ({primarySubjectObj.label}) — {presetTopics.length} موضوع
                  </label>
                  <select
                    key={primarySubjectObj.id}
                    defaultValue=""
                    onChange={(e) => {
                      const picked = presetTopics.find((t) => t.id === e.target.value);
                      if (picked) applyPresetTopic(primarySubjectObj, picked);
                    }}
                    dir={primarySubjectObj.direction}
                    className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#0B0F17] text-white focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/30 focus:border-[#2DD4BF]"
                  >
                    <option value="" disabled>
                      -- اختر موضوعاً جاهزاً لتعبئة العنوان والأسئلة تلقائياً (أو اكتب يدوياً بالأسفل) --
                    </option>
                    {presetTopics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.number}. {topic.title}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-[#94A3B8]">
                    بمجرد الاختيار سيتم ملء عنوان البحث، السؤال الرئيسي، والأسئلة الفرعية للطلاب تلقائياً، ويمكنك التعديل عليها يدوياً بعدها.
                  </p>

                  {presetSelectedMap[primarySubjectObj.id] && (
                    <div className="mt-2 p-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/[0.12] text-xs text-[#FDE68A] leading-relaxed">
                      <strong className="font-bold text-[#FBBF24]">⚠️ يرجى التأكد والمراجعة: </strong>
                      تمت تعبئة الأسئلة الفرعية المسندة للطلاب تلقائياً في الخطوة 04 بالأسفل. يرجى مراجعتها والتأكد من صحتها ومطابقتها لما طلبه المعلم، ويمكنك التعديل عليها يدوياً بحرية قبل الإرسال.
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">عنوان البحث *</label>
                <input
                  type="text"
                  required
                  dir={getLanguageDirection(primarySubjectObj.language)}
                  value={subjectDetails[primarySubjectObj.id]?.title || ''}
                  onChange={(e) => updateSubjectField(primarySubjectObj.id, 'title', e.target.value)}
                  placeholder={
                    primarySubjectObj.direction === 'rtl'
                      ? 'اكتب عنوان البحث كاملاً كما طلبه المعلم'
                      : 'Enter the full research title in the subject language'
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">السؤال البحثي الرئيسي *</label>
                <textarea
                  required
                  rows={2}
                  dir={getLanguageDirection(primarySubjectObj.language)}
                  value={subjectDetails[primarySubjectObj.id]?.mainQuestion || ''}
                  onChange={(e) => updateSubjectField(primarySubjectObj.id, 'mainQuestion', e.target.value)}
                  placeholder={
                    primarySubjectObj.direction === 'rtl'
                      ? 'مثال: كيف أثرت التحولات التكنولوجية الحديثة على كفاءة الطاقة في مصر؟'
                      : 'Write the main guiding research question'
                  }
                  className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Bundle Shared Member Names (3 to 5 students, names only — sub-questions go inside each subject tab) */}
        {isBundle && (
          <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <div>
                <h3 className="text-sm font-bold text-white">أسماء أعضاء المجموعة (من 3 إلى 5 طلاب)</h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  تظهر نفس هذه الأسماء تلقائياً داخل كل مادة، ولكل طالب خانة سؤال فرعي مستقلة في كل مادة.
                </p>
              </div>
              {members.length < 5 && (
                <button
                  type="button"
                  onClick={addMember}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#2DD4BF] border border-[#2DD4BF]/30 bg-[#111726] hover:bg-[#2DD4BF]/[0.12] rounded-lg cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة طالب {members.length === 3 ? 'رابع' : 'خامس'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {members.map((member, idx) => (
                <div key={member.id} className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                      اسم الطالب {idx + 1} *
                    </label>
                    <input
                      type="text"
                      required
                      value={member.name}
                      onChange={(e) => updateMember(member.id, 'name', e.target.value)}
                      placeholder="الاسم الثلاثي للطالب"
                      className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                    />
                  </div>
                  {members.length > 3 && idx >= 3 && (
                    <button
                      type="button"
                      onClick={() => removeMember(member.id)}
                      aria-label="حذف الطالب"
                      className="p-2.5 text-[#64748B] hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Step 3: Payment & Proof Upload */}
      <section className="space-y-5">
        <div className="border-b border-white/[0.08] pb-3">
          <h2 className="text-xl font-bold text-white">03. الدفع وإثبات التحويل</h2>
          <p className="text-xs text-[#94A3B8] mt-1">
            حوّل مبلغ <strong className="text-white tabular-nums">{effectivePrice} جنيه</strong> ثم ارفع صورة الإيصال وأدخل الرقم المحوّل منه.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6">
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { id: 'vodafone_cash', label: 'فودافون كاش' },
                  { id: 'instapay', label: 'إنستاباي' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMethod(m.id)}
                  className={`py-2.5 px-4 text-sm font-semibold rounded-lg border transition-colors cursor-pointer ${
                    paymentMethod === m.id
                      ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                      : 'bg-[#111726] border-white/[0.12] text-[#CBD5E1] hover:bg-white/[0.06]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="p-4 bg-white/[0.03] border border-white/[0.08] rounded-lg flex items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#94A3B8] mb-1">
                  {paymentMethod === 'vodafone_cash' ? 'رقم التحويل (فودافون كاش)' : 'حساب التحويل (إنستاباي)'}
                </div>
                <div dir="ltr" className="text-lg font-bold text-white font-mono tabular-nums">
                  {activeWalletNumber || '01278587614'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyValue(activeWalletNumber || '01278587614', paymentMethod)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-white/[0.12] bg-[#111726] hover:bg-white/[0.08] rounded-lg cursor-pointer shrink-0"
              >
                {copiedField === paymentMethod ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#2DD4BF]" />
                    <span>تم النسخ</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ</span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                رقم الهاتف المحوّل منه *
              </label>
              <input
                type="tel"
                required
                dir="ltr"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                placeholder="01XXXXXXXXX"
                className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
              />
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col">
            <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
              صورة إثبات التحويل (Screenshot) *
            </label>
            <label className="flex-1 min-h-[175px] border-2 border-dashed border-white/[0.12] hover:border-[#2DD4BF] rounded-xl flex flex-col items-center justify-center p-4 text-center cursor-pointer transition-colors bg-white/[0.025]">
              <input
                type="file"
                accept="image/*"
                onChange={handleReceiptChange}
                className="hidden"
              />
              {receiptPreview ? (
                <div className="w-full space-y-2">
                  <img
                    src={receiptPreview}
                    alt="معاينة إثبات التحويل"
                    className="max-h-40 mx-auto rounded-lg object-contain border border-white/[0.08] bg-[#111726]"
                  />
                  <div className="text-xs font-semibold text-[#2DD4BF] inline-flex items-center gap-1.5">
                    <FileImage className="w-3.5 h-3.5" />
                    <span>تم رفع الصورة — اضغط للاستبدال</span>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-[#94A3B8]">
                  <Upload className="w-6 h-6 mx-auto text-[#2DD4BF]" />
                  <div className="text-sm font-semibold text-[#F1F5F9]">اضغط لرفع صورة التحويل</div>
                  <div className="text-xs">PNG أو JPG واضحة تظهر رقم العملية والمبلغ</div>
                </div>
              )}
            </label>
          </div>
        </div>
      </section>

      {/* Step 4: Single-subject members OR Independent 4-Subject Tabs for Bundle */}
      {!isBundle ? (
        <section className="space-y-5">
          <div className="border-b border-white/[0.08] pb-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-white">04. أعضاء المجموعة (من 3 إلى 5 طلاب)</h2>
              <p className="text-xs text-[#94A3B8] mt-1">
                يبدأ النموذج إلزامياً بثلاثة طلاب مع إمكانية إضافة طالب رابع أو خامس، وتُدرج استمارة عمل فردي لكل طالب داخل الـ PDF.
              </p>
            </div>

            <button
              type="button"
              disabled={!isSingleSuggestUnlocked || !primarySubjectObj || suggestLoadingId === primarySubjectObj.id}
              onClick={() => primarySubjectObj && void handleSuggestForSubject(primarySubjectObj)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                isSingleSuggestUnlocked
                  ? 'bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] cursor-pointer'
                  : 'bg-white/[0.04] text-[#64748B] border border-white/[0.08] cursor-not-allowed'
              }`}
            >
              {isSingleSuggestUnlocked ? <Lightbulb className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span>
                {primarySubjectObj && suggestLoadingId === primarySubjectObj.id
                  ? 'جاري اقتراح الأسئلة...'
                  : 'اقتراح الأسئلة الفرعية'}
              </span>
            </button>
          </div>

          {!isSingleSuggestUnlocked && (
            <p className="text-xs text-[#94A3B8] bg-white/[0.03] border border-white/[0.08] rounded-lg px-4 py-2.5">
              تُفتح ميزة اقتراح الأسئلة الفرعية تلقائياً بعد: اختيار المادة وإدخال عنوان البحث + رفع صورة إثبات الدفع + كتابة رقم الهاتف المحوّل منه.
            </p>
          )}

          {primarySubjectObj && suggestMsgs[primarySubjectObj.id] && (
            <div className="text-xs text-[#2DD4BF] bg-[#2DD4BF]/[0.1] border border-[#2DD4BF]/25 rounded-lg px-4 py-2.5">
              {suggestMsgs[primarySubjectObj.id]}
            </div>
          )}
          {primarySubjectObj && suggestErrors[primarySubjectObj.id] && (
            <div className="text-xs text-[#FCD34D] bg-[#F59E0B]/[0.1] border border-[#F59E0B]/30 rounded-lg px-4 py-2.5">
              {suggestErrors[primarySubjectObj.id]}
            </div>
          )}

          <div className="space-y-3">
            {members.map((member, idx) => (
              <div key={member.id} className="bg-[#111726] border border-white/[0.08] rounded-xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-3.5 items-start">
                <div className="md:col-span-4">
                  <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                    اسم الطالب {idx + 1} *
                  </label>
                  <input
                    type="text"
                    required
                    value={member.name}
                    onChange={(e) => updateMember(member.id, 'name', e.target.value)}
                    placeholder="الاسم الثلاثي للطالب"
                    className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                  />
                </div>
                <div className={members.length > 3 && idx >= 3 ? 'md:col-span-7' : 'md:col-span-8'}>
                  <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                    السؤال الفرعي المسند للطالب {idx + 1} *
                  </label>
                  <input
                    type="text"
                    required
                    dir={primarySubjectObj ? primarySubjectObj.direction : 'rtl'}
                    value={member.subQuestion}
                    onChange={(e) => updateMember(member.id, 'subQuestion', e.target.value)}
                    placeholder={
                      primarySubjectObj && primarySubjectObj.direction === 'ltr'
                        ? 'Assigned sub-question in the subject language'
                        : 'اكتب السؤال الفرعي المسند لهذا الطالب'
                    }
                    className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                  />
                </div>
                {members.length > 3 && idx >= 3 && (
                  <div className="md:col-span-1 flex md:justify-end md:pt-6">
                    <button
                      type="button"
                      onClick={() => removeMember(member.id)}
                      aria-label="حذف الطالب"
                      className="p-2.5 text-[#64748B] hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {members.length < 5 && (
            <button
              type="button"
              onClick={addMember}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#2DD4BF] border border-[#2DD4BF]/30 bg-[#111726] hover:bg-[#2DD4BF]/[0.12] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة طالب {members.length === 3 ? 'رابع' : 'خامس'}</span>
            </button>
          )}
        </section>
      ) : (
        <section className="space-y-5">
          <div className="border-b border-white/[0.08] pb-3">
            <h2 className="text-xl font-bold text-white">
              04. تفاصيل وأسئلة كل مادة داخل الباكج (4 ملفات PDF منفصلة)
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              املأ عنوان البحث والسؤال الرئيسي والأسئلة الفرعية لأعضاء المجموعة بشكل مستقل لكل مادة وبنفس لغة المادة.
            </p>
          </div>

          {bundleSubjects.length === 0 ? (
            <div className="bg-white/[0.03] border border-white/[0.08] rounded-xl p-8 text-center text-sm text-[#94A3B8]">
              اختر أحد المسارات الأربعة في الخطوة 01 لفتح أقسام المواد الأربع تلقائياً.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Subject Tabs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {bundleSubjects.map((sub, idx) => {
                  const active = idx === activeBundleTab;
                  const complete = isBundleSubjectComplete(sub);
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setActiveBundleTab(idx)}
                      dir={sub.direction}
                      className={`px-3.5 py-3 rounded-xl border text-xs font-bold transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        active
                          ? 'bg-[#2DD4BF] border-[#2DD4BF] text-[#0B0F17]'
                          : complete
                            ? 'bg-[#2DD4BF]/[0.1] border-[#2DD4BF]/40 text-white hover:bg-[#2DD4BF]/[0.16]'
                            : 'bg-[#111726] border-white/[0.08] text-[#94A3B8] hover:border-[#2DD4BF]/50 hover:text-white'
                      }`}
                    >
                      <span className="truncate">
                        {idx + 1}. {sub.label}
                      </span>
                      {complete && (
                        <Check
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#0B0F17]' : 'text-[#2DD4BF]'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Active Independent Subject Card */}
              {activeBundleSubject && (() => {
                const sub = activeBundleSubject;
                const dir = getLanguageDirection(sub.language);
                const unlocked = isBundleSubjectSuggestUnlocked(sub.id);
                const loading = suggestLoadingId === sub.id;
                const presetTopics = getTopicsForOrderSubject(
                  educationSystem,
                  sub.label,
                  sub.id
                );

                return (
                  <div className="bg-[#111726] border border-white/[0.08] rounded-xl p-5 sm:p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
                      <div>
                        <div className="text-base font-bold text-white" dir={dir}>
                          {activeBundleTab + 1}. {sub.label}
                        </div>
                        <div className="text-xs text-[#94A3B8] mt-0.5">
                          لغة البحث والاستمارات: {getLanguageDisplayName(sub.language)}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!unlocked || loading}
                        onClick={() => void handleSuggestForSubject(sub)}
                        className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                          unlocked
                            ? 'bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] cursor-pointer'
                            : 'bg-white/[0.04] text-[#64748B] border border-white/[0.08] cursor-not-allowed'
                        }`}
                      >
                        {unlocked ? <Lightbulb className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                        <span>
                          {loading ? 'جاري اقتراح الأسئلة...' : `اقتراح أسئلة ${sub.label}`}
                        </span>
                      </button>
                    </div>

                    {!unlocked && (
                      <p className="text-xs text-[#94A3B8] bg-white/[0.03] border border-white/[0.08] rounded-lg px-4 py-2.5">
                        يُفتح زر الاقتراح لهذه المادة بعد: إدخال عنوان البحث الخاص بها + رفع صورة إثبات الدفع + كتابة رقم الهاتف المحوّل منه.
                      </p>
                    )}

                    {suggestMsgs[sub.id] && (
                      <div className="text-xs text-[#2DD4BF] bg-[#2DD4BF]/[0.1] border border-[#2DD4BF]/25 rounded-lg px-4 py-2.5">
                        {suggestMsgs[sub.id]}
                      </div>
                    )}
                    {suggestErrors[sub.id] && (
                      <div className="text-xs text-[#FCD34D] bg-[#F59E0B]/[0.1] border border-[#F59E0B]/30 rounded-lg px-4 py-2.5">
                        {suggestErrors[sub.id]}
                      </div>
                    )}

                    {/* اختيار من الموضوعات المعتمدة داخل كل تبويب في الباكج */}
                    {presetTopics.length > 0 && (
                      <div className="p-3.5 rounded-xl border border-[#2DD4BF]/25 bg-[#2DD4BF]/[0.06] space-y-2">
                        <label className="block text-xs font-bold text-[#2DD4BF]">
                          اختر من الموضوعات المعتمدة لمادة ({sub.label}) — {presetTopics.length} موضوع
                        </label>
                        <select
                          key={sub.id}
                          defaultValue=""
                          onChange={(e) => {
                            const picked = presetTopics.find((t) => t.id === e.target.value);
                            if (picked) applyPresetTopic(sub, picked);
                          }}
                          dir={dir}
                          className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg bg-[#0B0F17] text-white focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/30 focus:border-[#2DD4BF]"
                        >
                          <option value="" disabled>
                            -- اختر موضوعاً جاهزاً لتعبئة العنوان والأسئلة تلقائياً (أو اكتب يدوياً بالأسفل) --
                          </option>
                          {presetTopics.map((topic) => (
                            <option key={topic.id} value={topic.id}>
                              {topic.number}. {topic.title}
                            </option>
                          ))}
                        </select>
                        <p className="text-[11px] text-[#94A3B8]">
                          بمجرد الاختيار سيتم ملء عنوان البحث، السؤال الرئيسي، والأسئلة الفرعية للطلاب تلقائياً لهذه المادة، ويمكنك التعديل عليها يدوياً بعدها.
                        </p>

                        {presetSelectedMap[sub.id] && (
                          <div className="mt-2 p-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/[0.12] text-xs text-[#FDE68A] leading-relaxed">
                            <strong className="font-bold text-[#FBBF24]">⚠️ يرجى التأكد والمراجعة: </strong>
                            تمت تعبئة الأسئلة الفرعية المسندة للطلاب لهذه المادة تلقائياً بالأسفل. يرجى مراجعتها والتأكد من صحتها ومطابقتها لما طلبه المعلم، ويمكنك التعديل عليها يدوياً بحرية قبل الإرسال.
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                          عنوان البحث لمادة ({sub.label}) *
                        </label>
                        <input
                          type="text"
                          dir={dir}
                          value={subjectDetails[sub.id]?.title || ''}
                          onChange={(e) => updateSubjectField(sub.id, 'title', e.target.value)}
                          placeholder={
                            dir === 'rtl'
                              ? 'اكتب عنوان البحث الخاص بهذه المادة كاملاً'
                              : `Enter the research title in ${getLanguageDisplayName(sub.language)}`
                          }
                          className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#CBD5E1] mb-1.5">
                          السؤال البحثي الرئيسي لمادة ({sub.label}) *
                        </label>
                        <textarea
                          rows={2}
                          dir={dir}
                          value={subjectDetails[sub.id]?.mainQuestion || ''}
                          onChange={(e) => updateSubjectField(sub.id, 'mainQuestion', e.target.value)}
                          placeholder={
                            dir === 'rtl'
                              ? 'اكتب السؤال البحثي الرئيسي لهذه المادة'
                              : `Write the main research question in ${getLanguageDisplayName(sub.language)}`
                          }
                          className="w-full px-3.5 py-2.5 text-sm border border-white/[0.12] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                        />
                      </div>
                    </div>

                    {/* Per-Member Independent Sub-Questions for THIS Subject */}
                    <div className="pt-3 border-t border-white/[0.06] space-y-3">
                      <div className="text-xs font-bold text-white">
                        الأسئلة الفرعية لأعضاء المجموعة في هذه المادة ({getLanguageDisplayName(sub.language)})
                      </div>
                      {members.map((member, mIdx) => (
                        <div
                          key={`${sub.id}_${member.id}`}
                          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center bg-white/[0.025] border border-white/[0.08] rounded-lg p-3.5"
                        >
                          <div className="md:col-span-4 text-xs font-bold text-[#F1F5F9] truncate">
                            {mIdx + 1}. {member.name.trim() || `الطالب رقم ${mIdx + 1}`}
                          </div>
                          <div className="md:col-span-8">
                            <input
                              type="text"
                              dir={dir}
                              value={subjectSubQuestions[sub.id]?.[member.id] || ''}
                              onChange={(e) => updateBundleSubQuestion(sub.id, member.id, e.target.value)}
                              placeholder={
                                dir === 'rtl'
                                  ? `السؤال الفرعي للطالب ${mIdx + 1} في ${sub.label}`
                                  : `Sub-question for student ${mIdx + 1} in ${getLanguageDisplayName(sub.language)}`
                              }
                              className="w-full px-3 py-2 text-sm border border-white/[0.12] rounded-lg bg-[#111726] focus:outline-none focus:ring-2 focus:ring-[#2DD4BF]/25 focus:border-[#2DD4BF]"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Quick Next/Prev Tab Navigation */}
                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        disabled={activeBundleTab === 0}
                        onClick={() => setActiveBundleTab((t) => Math.max(0, t - 1))}
                        className="px-3.5 py-2 text-xs font-semibold text-[#94A3B8] border border-white/[0.12] rounded-lg hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
                      >
                        المادة السابقة
                      </button>
                      <button
                        type="button"
                        disabled={activeBundleTab >= bundleSubjects.length - 1}
                        onClick={() =>
                          setActiveBundleTab((t) => Math.min(bundleSubjects.length - 1, t + 1))
                        }
                        className="px-3.5 py-2 text-xs font-semibold text-[#2DD4BF] border border-[#2DD4BF]/30 rounded-lg hover:bg-[#2DD4BF]/[0.12] disabled:opacity-40 cursor-pointer"
                      >
                        المادة التالية
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </section>
      )}

      {submitError && (
        <div className="p-4 bg-red-500/[0.1] border border-red-500/25 rounded-xl text-sm text-red-300 leading-relaxed">
          {submitError}
        </div>
      )}

      {/* Submit Bar */}
      <div className="pt-4 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-sm text-[#94A3B8]">
          إجمالي المستحق: <strong className="text-white tabular-nums">{effectivePrice} جنيه</strong>
          <span className="mx-2 text-white/20">·</span>
          <span>الحالة عند الإرسال: قيد المراجعة</span>
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="px-8 py-3 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] text-sm font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          {submitting
            ? 'جاري إرسال الطلب وحفظ المرفقات...'
            : isBundle
              ? 'إرسال طلب باكج البكالوريا (4 مواد)'
              : 'إرسال طلب البحث'}
        </button>
      </div>
    </form>
  );
}
