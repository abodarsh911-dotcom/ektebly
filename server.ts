import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Initialize Firebase Admin SDK using Service Account Key from env
const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
if (rawServiceAccount && !getApps().length) {
  try {
    const parsedCred = JSON.parse(rawServiceAccount);
    initializeApp({
      credential: cert(parsedCred),
    });
  } catch (e) {
    console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:', e);
  }
}

async function createFirebaseCustomToken(
  uid: string,
  claims?: Record<string, unknown>
): Promise<string | null> {
  if (!getApps().length) return null;
  try {
    return await getAuth().createCustomToken(uid, claims);
  } catch (err) {
    console.error('Custom token creation error:', err);
    return null;
  }
}

// Ephemeral in-memory fallback if SESSION_SECRET is unset
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const ALLOWED_LANGUAGES = ['ar', 'en', 'fr', 'de', 'it', 'es'] as const;
type LangCode = (typeof ALLOWED_LANGUAGES)[number];

const LANG_NAME_MAP: Record<LangCode, string> = {
  ar: 'Simple, clear Modern Standard Arabic (الفصحى البسيطة والواضحة الخالية تماماً من العامية المصرية)',
  en: 'Academic English',
  fr: 'Français académique',
  de: 'Akademisches Deutsch',
  it: 'Italiano accademico',
  es: 'Español académico',
};

const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite';

function createGenAIClient(overrideKey?: string): GoogleGenAI | null {
  const key = (overrideKey && overrideKey.trim().length > 10 ? overrideKey.trim() : process.env.GEMINI_API_KEY)?.trim();
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
      timeout: 120000,
    },
  });
}

function getEffectiveServerKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

interface ModelAttempt {
  apiKey: string;
  model: string;
  thinkingLevel: 'minimal' | 'low';
  usingServerFallback: boolean;
}

function buildModelAttempts(overrideApiKey: string | undefined, _requestedModel: string): ModelAttempt[] {
  const customKey = overrideApiKey && overrideApiKey.trim().length > 10 ? overrideApiKey.trim() : '';
  const serverKey = getEffectiveServerKey();
  const attempts: ModelAttempt[] = [];

  if (customKey) {
    // 2 retries on custom key with gemini-3.5-flash-lite
    attempts.push(
      { apiKey: customKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: false },
      { apiKey: customKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: false }
    );
    if (serverKey && serverKey !== customKey) {
      attempts.push(
        { apiKey: serverKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: true },
        { apiKey: serverKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: true }
      );
    }
  } else if (serverKey) {
    // 3 attempts total on server key with gemini-3.5-flash-lite
    attempts.push(
      { apiKey: serverKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: false },
      { apiKey: serverKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: false },
      { apiKey: serverKey, model: DEFAULT_TEXT_MODEL, thinkingLevel: 'low', usingServerFallback: false }
    );
  }
  return attempts;
}

function isRetryableModelError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('503') ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('thinking_level') ||
    lower.includes('not supported') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('api_key_invalid') ||
    lower.includes('permission_denied')
  );
}

function classifyGeminiError(error: unknown, failedModel?: string): { code: string; adminMessage: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  const modelSuffix = failedModel ? ` (${failedModel})` : '';
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      code: 'QUOTA_EXCEEDED',
      adminMessage: `تم استنفاد رصيد أو حصة مفتاح التوليد الحالي${modelSuffix} (429 RESOURCE_EXHAUSTED). يرجى التبديل إلى مفتاح مدفوع أو انتظار تجدد الحصة.`,
    };
  }
  if (lower.includes('401') || lower.includes('403') || lower.includes('api_key_invalid') || lower.includes('permission_denied')) {
    return {
      code: 'API_KEY_INVALID',
      adminMessage: `مفتاح التوليد غير صالح أو لا يملك صلاحية الوصول${modelSuffix} (401/403). يرجى مراجعة الإعدادات وتحديث المفتاح.`,
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      code: 'MODEL_NOT_FOUND',
      adminMessage: `النموذج المحدد غير متوفر لهذا المفتاح${modelSuffix} (404). يرجى التحقق من اسم النموذج في الإعدادات.`,
    };
  }
  if (lower.includes('missing_key') || lower.includes('no key')) {
    return {
      code: 'MISSING_KEY',
      adminMessage: 'لا يوجد مفتاح توليد مفعّل حالياً في إعدادات النظام أو الخادم.',
    };
  }
  return {
    code: 'GENERATION_FAILED',
    adminMessage: `تعذر إتمام عملية التوليد مؤقتاً${modelSuffix}: ${raw.slice(0, 260)}`,
  };
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function normalizeLanguage(lang: unknown): LangCode {
  if (typeof lang === 'string' && (ALLOWED_LANGUAGES as readonly string[]).includes(lang)) {
    return lang as LangCode;
  }
  return 'ar';
}

function sanitizeText(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

interface SessionPayload {
  uid: string;
  phone: string;
  name: string;
  exp: number;
}

function signSession(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifySession(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  try {
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

const PHONE_ACCOUNT_NOTE = 'PHONE_AUTH';
const EGYPT_PHONE_REGEX = /^01[0125]\d{8}$/;

interface PhoneAccount {
  phone: string;
  name: string;
  salt: string;
  hash: string;
}

// Firestore REST API helpers (persistent phone accounts)
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'elemental-acrobat-r4flp';
const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-2ca43d68-d894-43a8-9125-a0f4b7d59096';
const PHONE_ACCOUNTS_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/phone_accounts`;

async function getPhoneAccount(phone: string): Promise<PhoneAccount | null> {
  const res = await fetch(`${PHONE_ACCOUNTS_URL}/${encodeURIComponent(phone)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore read failed: ${res.status}`);
  const data = (await res.json()) as {
    fields?: {
      phone?: { stringValue?: string };
      name?: { stringValue?: string };
      salt?: { stringValue?: string };
      hash?: { stringValue?: string };
    };
  };
  const f = data.fields;
  if (!f?.salt?.stringValue || !f?.hash?.stringValue) return null;
  return {
    phone: f.phone?.stringValue || phone,
    name: f.name?.stringValue || '',
    salt: f.salt.stringValue,
    hash: f.hash.stringValue,
  };
}

async function savePhoneAccount(account: PhoneAccount): Promise<void> {
  const res = await fetch(`${PHONE_ACCOUNTS_URL}/${encodeURIComponent(account.phone)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        phone: { stringValue: account.phone },
        name: { stringValue: account.name },
        salt: { stringValue: account.salt },
        hash: { stringValue: account.hash },
        createdAt: { stringValue: new Date().toISOString() },
      },
    }),
  });
  if (!res.ok) throw new Error(`Firestore write failed: ${res.status}`);
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return { salt: useSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(storedHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

const rawAdminPhone1 = sanitizeText(process.env.ADMIN_PHONE_1, 20).replace(/\s+/g, '');
const rawAdminPhone2 = sanitizeText(process.env.ADMIN_PHONE_2, 20).replace(/\s+/g, '');
const ADMIN_PHONE_1 = EGYPT_PHONE_REGEX.test(rawAdminPhone1) ? rawAdminPhone1 : '01151505979';
const ADMIN_PHONE_2 = EGYPT_PHONE_REGEX.test(rawAdminPhone2) ? rawAdminPhone2 : '01157258971';
const ADMIN_2_FALLBACK_SALT = '7e0744554120cfa1036df8aab7a248ef';
const ADMIN_2_FALLBACK_HASH =
  '2c5161a1d3f2fde799878151341bac1b543487baa1278a53f42bf2af3ed139f6c0cb87e6dcca72e96470048eb2806f5d5f4a5f4aaf54e61dcf12d76deec58f96';

interface SectionBlueprint {
  index: number;
  role: 'intro' | 'mabhath' | 'field_study' | 'conclusion' | 'curriculum' | 'references';
  title: string;
  focus: string;
  targetWords: number;
  studentName?: string;
  subQuestion?: string;
}

const MABHATH_ORDINALS_AR = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
const MABHATH_OPENING_STYLES_AR = [
  'ابدأ مباشرة بسؤال عملي أو ملاحظة من حياة الطالب اليومية داخل المدرسة أو البيت ثم ادخل في الشرح العلمي.',
  'ابدأ بمثال واقعي أو رقم/حقيقة موثوقة مرتبطة بالواقع المصري ثم اربطها بالفكرة الأساسية للسؤال الفرعي.',
  'ابدأ بتفكيك سوء فهم شائع يقع فيه الطلاب عند دراسة هذا الجزء، ثم وضّح الصورة الصحيحة بالأدلة.',
  'ابدأ بمقارنة سريعة بين وضع سابق ووضع حالي يلمسه جيلنا، ثم اشرح التفاصيل العلمية والعملية.',
  'ابدأ بموقف تطبيقي قصير من المعمل أو الدراسة أو النشاط الطلابي يمهّد مباشرة لتحليل المحور.',
];

function getSectionBlueprints(
  lang: LangCode,
  members: Array<{ name: string; subQuestion: string }>
): SectionBlueprint[] {
  const safeMembers = members.length >= 3 ? members.slice(0, 5) : [
    ...members,
    ...Array.from({ length: Math.max(0, 3 - members.length) }, (_, i) => ({
      name: `طالب ${members.length + i + 1}`,
      subQuestion: '',
    })),
  ];

  const blueprints: SectionBlueprint[] = [];

  if (lang === 'ar') {
    const memberSummary = safeMembers
      .map((m, i) => `${i + 1}. الطالب (${m.name}): ${m.subQuestion || 'المحور الفرعي'}`)
      .join(' | ');

    blueprints.push({
      index: 0,
      role: 'intro',
      title: 'مقدمة البحث وأهمية الإشكالية',
      targetWords: 880,
      focus: [
        'اكتب هذا القسم ليمتد قرابة صفحتين منظمتين وممتلئتين بالتسلسل الدقيق التالي (مع استخدام عناوين فرعية ### واضحة):',
        '1. ### تمهيد للموضوع — مدخل طبيعي وواقعي بأسلوب طالب تانية بكالوريا يوضح لماذا يهمنا هذا الموضوع فعلياً في دراستنا وحياتنا اليومية في مصر.',
        '2. ### الإشكالية المركزية وأهميتها — صياغة واضحة للمشكلة البحثية وأسباب اختيارنا لها دون تضخيم إنشائي.',
        `3. ### السؤال البحثي الرئيسي وتقسيمه إلى أسئلة فرعية — اعرض السؤال الرئيسي بوضوح، ثم اعرض قائمة مرقمة بتقسيم الأسئلة الفرعية على أعضاء الفريق: ${memberSummary}.`,
        '4. ### أهداف البحث الرئيسية — 5 إلى 6 نقاط عملية ومحددة يريد الفريق الوصول إليها.',
        '5. ### منهجية البحث وخطة العمل — وضّح الأدوات التي اعتمدناها (القراءة والتحليل، المقارنة، الاستبيان الميداني لعينة من طلاب الصف الثاني الثانوي) وكيف قسّمنا العمل بين أعضاء المجموعة.',
      ].join('\n'),
    });

    safeMembers.forEach((m, idx) => {
      const ordinal = MABHATH_ORDINALS_AR[idx] || `${idx + 1}`;
      const openingStyle = MABHATH_OPENING_STYLES_AR[idx] || MABHATH_OPENING_STYLES_AR[0];
      blueprints.push({
        index: blueprints.length,
        role: 'mabhath',
        title: `المبحث ${ordinal}: ${m.subQuestion || 'التحليل العلمي والعملي للمحور'}`,
        studentName: m.name,
        subQuestion: m.subQuestion,
        targetWords: 1120,
        focus: [
          `هذا مبحث مستقل تماماً من إعداد الطالب: (${m.name})، ومخصص للإجابة عن سؤاله الفرعي فقط: "${m.subQuestion}".`,
          `تنوع الأسلوب (مهم جداً): ${openingStyle}`,
          'نظّم المبحث بالتسلسل التالي باستخدام عناوين فرعية (###):',
          '- 3 إلى 4 عناوين فرعية متعمقة ومنظمة تغطي الفهم العلمي والأدلة والأمثلة الواقعية من بيئتنا الدراسية والمصرية.',
          '- أضف جدول مقارنة أو جدول تحليل منظم واحد على الأقل بتنسيق Markdown يوضح العناصر أو المقارنات أو التطبيقات بشكل مرتب وواضح.',
          '- أضف نقاطاً عملية مركزة تسهل على الطالب والقارئ استيعاب الفكرة الأساسية.',
          '- ### خلاصة المبحث — فقرة موجزة ومباشرة (4 إلى 6 أسطر) تجمع أهم ما توصل إليه الطالب في هذا المبحث تحديداً.',
          '- ### مصادر المبحث — اذكر 3 إلى 4 مصادر حقيقية وموثوقة اعتمد عليها هذا الطالب فقط (مثل كتاب الوزارة، بنك المعرفة المصري EKB، مكتبة الإسكندرية، أو كتاب/دورية حقيقية).',
          'ممنوع تماماً تكرار نفس الجمل التمهيدية أو القوالب النصية المستخدمة في المباحث الأخرى.',
        ].join('\n'),
      });
    });

    blueprints.push({
      index: blueprints.length,
      role: 'field_study',
      title: 'الدراسة الميدانية (الاستبيان وتحليل النتائج)',
      targetWords: 860,
      focus: [
        'اكتب قسم الدراسة الميدانية ليخرج في صفحتين منظمتين تماماً بالتقسيم التالي وبدقة شديدة في تنسيق جداول Markdown:',
        '### تمهيد الدراسة الميدانية',
        'فقرة قصيرة (3 إلى 4 أسطر) توضح هدف الاستبيان وعدد أفراد العينة (مثلاً 40 طالباً وطالبة من الصف الثاني الثانوي بنظام البكالوريا المصرية بالمدرسة).',
        '### الجدول الأول: استمارة استبيان ميداني للطلاب',
        'أنشئ جدول Markdown يتكون من **11 عبارة بالضبط** مرتبطة بموضوع البحث وأسئلته الفرعية بالأعمدة التالية حرفياً:',
        '| م | العبارة | نعم | أحياناً | لا |',
        'اترك خانات (نعم / أحياناً / لا) قابلة للتحديد برمز ☐.',
        '### الأسئلة المفتوحة ونموذج الإجابة الطلابية',
        'اكتب **سؤالين مفتوحين** مرتبطين مباشرة بالموضوع، وتحت كل سؤال اكتب نموذج إجابة طلابية واقعية وطبيعية بصوت طالب ثانوي.',
        '<!-- PAGE_SPLIT_FIELD_STUDY -->',
        '### الجدول الثاني: تجميع وتحليل نتائج الاستبيان',
        'أنشئ جدول Markdown يعرض تحليل نفس الـ 11 عبارة لعينة الـ 40 طالباً بحيث تتطابق الأرقام حسابياً 100% (مجموع نعم + أحياناً + لا = 40، ونسبة «نعم» = نعم ÷ 40 × 100%، والمتوسط المرجح من 3 = (نعم×3 + أحياناً×2 + لا×1) ÷ 40) بالأعمدة التالية:',
        '| م | العبارة المختصرة | نعم | أحياناً | لا | نسبة «نعم» | المتوسط (من 3) |',
        'أضف في آخر الجدول صف «المتوسط العام للاستبيان».',
        '### قراءة تحليلية سريعة لنتائج الاستبيان',
        '3 فقرات قصيرة أو نقاط محددة تقرأ الأرقام بصدق ومنطق طالب يفهم بياناته دون مبالغات.',
      ].join('\n'),
    });

    blueprints.push({
      index: blueprints.length,
      role: 'conclusion',
      title: 'الخاتمة والنتائج والتوصيات الاستراتيجية',
      targetWords: 820,
      focus: [
        'اكتب الخاتمة والنتائج والتوصيات بالترتيب التالي (مع عناوين فرعية ### واضحة):',
        '1. ### الإجابة المباشرة على السؤال البحثي الرئيسي — إجابة واضحة، مركزة، ومباشرة دون مراوغة أو جمل إنشائية.',
        '2. ### أبرز النتائج المستخلصة من الأسئلة الفرعية — قائمة مرقمة تربط كل نتيجة باسم الطالب وسؤاله الفرعي وبأدلة البحث والدراسة الميدانية.',
        '3. ### جدول التوصيات المصنفة حسب الفئات المستهدفة — جدول Markdown بالأعمدة التالية: | الفئة المستهدفة | التوصية العملية | آلية التنفيذ والأثر المتوقع | ويغطي الصفوف الأربعة بدقة: **الطلاب**، **المدرسة**، **الأسر**، **صناع المحتوى والجهات التعليمية** (توصيتان عمليتان واضحتان لكل فئة).',
        '4. ### مقترحات تطبيقية إضافية — 3 إلى 4 أفكار واقعية قابلة للتنفيذ داخل المدرسة أو في مشروع بحثي قادم.',
      ].join('\n'),
    });

    blueprints.push({
      index: blueprints.length,
      role: 'curriculum',
      title: 'الربط بالمنهج الدراسي',
      targetWords: 560,
      focus: [
        'هذا القسم يجب أن يملأ **صفحة واحدة منظمة بدقة** دون أن يزيد عن صفحة:',
        '### مصفوفة ربط نتائج البحث بمنهج الصف الثاني بكالوريا',
        'أنشئ جدول Markdown من 5 إلى 6 صفوف يربط بين وحدات ومحاور منهج الصف الثاني الثانوي بنظام البكالوريا المصرية للمادة المحددة وبين ما جمعه الطلاب في هذا البحث، بالأعمدة التالية:',
        '| محور المنهج / ناتج التعلم | ما يدرسه الطالب في المقرر | ربط المعلومات والنتائج التي جُمعت في البحث |',
        '### خلاصة الربط بالمنهج',
        'فقرة واضحة وطبيعية (5 إلى 7 أسطر) توضح كيف أفادنا هذا البحث في فهم دروس المادة وتطبيقها خارج حدود الحفظ.',
      ].join('\n'),
    });

    blueprints.push({
      index: blueprints.length,
      role: 'references',
      title: 'المصادر والمراجع',
      targetWords: 520,
      focus: [
        'اكتب قائمة مرقمة ومنظمة تحتوي على **ما لا يقل عن 12 مصدراً ولا يزيد عن 15 مصدراً** (مثلاً 14 مصدراً).',
        'شروط المصداقية الصارمة: يُمنع تماماً اختراع مصادر وهمية أو عشوائية أو روابط ملفقة. استخدم فقط مراجع حقيقية ومعتمدة ومناسبة للمادة المحددة، ومنوعة لتشمل جميع الفئات التالية:',
        '- الكتب المدرسية الرسمية لوزارة التربية والتعليم والتعليم الفني المصرية للمادة والصف الثاني الثانوي.',
        '- منصة بنك المعرفة المصري (EKB - ekb.eg).',
        '- مكتبة الإسكندرية (bibalex.org) أو منشوراتها الرقمية.',
        '- دوريات ومجلات علمية محكمة ومعروفة (عربية أو دولية حسب لغة المادة).',
        '- كتب أكاديمية حقيقية ومعروفة بمؤلفيها الحقيقيين ودار النشر وسنة الإصدار.',
        '- مواقع ومنظمات رسمية معتمدة (مثل الهيئة العامة للاستعلامات، الجهاز المركزي للتعبئة العامة والإحصاء، UNESCO، WHO، أو مؤسسات علمية رسمية مرتبطة بالمادة).',
        'نظّم كل مرجع بشكل أكاديمي متسق في سطر مرقم واضح من 1 إلى 14 بدون قطع أي كلمة أو مرجع في النهاية: (اسم المؤلف أو الجهة، سنة النشر، عنوان المرجع، دار النشر أو اسم الموقع الرسمي).',
        'قسّم القائمة بعناوين فرعية (###) واضحة مثل: أولاً: الكتب المدرسية والمنصات الوطنية، ثانياً: الكتب الأكاديمية والمراجع العلمية، ثالثاً: الدوريات المحكمة والمنظمات الرسمية.',
        'تأكد من إتمام كتابة المرجع الأخير كاملاً حتى النقطة النهائية.',
      ].join('\n'),
    });

    return blueprints;
  }

  const L: Record<Exclude<LangCode, 'ar'>, {
    intro: string;
    mabhath: (ord: number, sq: string) => string;
    field: string;
    conclusion: string;
    curriculum: string;
    refs: string;
  }> = {
    en: {
      intro: 'Introduction & Significance of the Research Problem',
      mabhath: (ord, sq) => `Chapter ${ord}: ${sq || 'Analytical Inquiry'}`,
      field: 'Field Study: Student Survey & Results Analysis',
      conclusion: 'Conclusion, Findings & Strategic Recommendations',
      curriculum: 'Curriculum Alignment Matrix (Grade 11 Baccalaureate)',
      refs: 'Sources & References',
    },
    fr: {
      intro: 'Introduction et Importance de la problématique',
      mabhath: (ord, sq) => `Chapitre ${ord} : ${sq || 'Étude analytique'}`,
      field: 'Étude de terrain : Questionnaire et Analyse des résultats',
      conclusion: 'Conclusion, Résultats et Recommandations stratégiques',
      curriculum: 'Lien avec le programme scolaire (2e Baccalauréat)',
      refs: 'Sources et Références',
    },
    de: {
      intro: 'Einleitung und Bedeutung der Forschungsfrage',
      mabhath: (ord, sq) => `Kapitel ${ord}: ${sq || 'Analytische Untersuchung'}`,
      field: 'Feldstudie: Schülerumfrage und Ergebnisauswertung',
      conclusion: 'Fazit, Ergebnisse und Strategische Empfehlungen',
      curriculum: 'Lehrplanverknüpfung (2. Sekundarstufe Bakkalaureat)',
      refs: 'Quellen und Literaturverzeichnis',
    },
    it: {
      intro: 'Introduzione e Rilevanza del Problema di Ricerca',
      mabhath: (ord, sq) => `Capitolo ${ord}: ${sq || 'Analisi Tematica'}`,
      field: 'Studio sul Campo: Sondaggio e Analisi dei Risultati',
      conclusion: 'Conclusione, Risultati e Raccomandazioni Strategiche',
      curriculum: 'Collegamento con il Programma Scolastico',
      refs: 'Fonti e Bibliografia',
    },
    es: {
      intro: 'Introducción e Importancia del Problema de Investigación',
      mabhath: (ord, sq) => `Capítulo ${ord}: ${sq || 'Análisis Temático'}`,
      field: 'Estudio de Campo: Encuesta y Análisis de Resultados',
      conclusion: 'Conclusión, Hallazgos y Recomendaciones Estratégicas',
      curriculum: 'Vinculación con el Currículo Escolar',
      refs: 'Fuentes y Referencias',
    },
  };

  const labels = L[lang];
  const memberSummary = safeMembers
    .map((m, i) => `${i + 1}. ${m.name}: ${m.subQuestion}`)
    .join(' | ');

  blueprints.push({
    index: 0,
    role: 'intro',
    title: labels.intro,
    targetWords: 880,
    focus: `Write strictly in ${LANG_NAME_MAP[lang]}. Include clear ### subheadings covering: 1. Engaging realistic background from a 2nd-year Egyptian Baccalaureate student perspective, 2. Core problem statement & significance, 3. Main research question and its division among team members (${memberSummary}), 4. Main research objectives (5-6 bullet points), 5. Research methodology and work plan.`,
  });

  safeMembers.forEach((m, idx) => {
    blueprints.push({
      index: blueprints.length,
      role: 'mabhath',
      title: labels.mabhath(idx + 1, m.subQuestion),
      studentName: m.name,
      subQuestion: m.subQuestion,
      targetWords: 1120,
      focus: `Strictly in ${LANG_NAME_MAP[lang]}. Independent chapter authored by student (${m.name}) answering ONLY: "${m.subQuestion}". Open with a distinct angle (angle #${idx + 1} — never repeat a template from other chapters). Include 3-4 clear ### subheadings, real-world examples connected to Egyptian high school life, at least one clean Markdown comparison table, focused takeaway bullets, a concise "Summary" (خلاصة) subsection, and 3-4 real chapter sources.`,
    });
  });

  blueprints.push({
    index: blueprints.length,
    role: 'field_study',
    title: labels.field,
    targetWords: 860,
    focus: [
      `Strictly in ${LANG_NAME_MAP[lang]}. Structure for exactly 2 A4 pages:`,
      'Short intro describing a sample of 40 Grade 11 Egyptian Baccalaureate students.',
      'Table 1 (Markdown): EXACTLY 11 survey statements with columns: | # | Statement | Yes | Sometimes | No | (use ☐ in option cells).',
      'Two open-ended questions, each followed by a realistic sample student answer.',
      'Put this EXACT marker on its own line between Table 1 and Table 2: <!-- PAGE_SPLIT_FIELD_STUDY -->',
      'Table 2 (Markdown): Results summary for the same 11 statements (sample N=40, Yes+Sometimes+No=40, Yes %, Weighted Mean out of 3.00) plus a final Overall Average row, followed by a brief analytical interpretation.',
    ].join('\n'),
  });

  blueprints.push({
    index: blueprints.length,
    role: 'conclusion',
    title: labels.conclusion,
    targetWords: 820,
    focus: `Strictly in ${LANG_NAME_MAP[lang]}. Include: 1. Direct answer to the main research question, 2. Key findings extracted from each student's sub-question, 3. A Markdown Strategic Recommendations Table by target group (Students, School, Families, Content Creators & Education Authorities — columns: | Target Group | Practical Recommendation | Implementation & Impact |), 4. Additional practical implementation ideas.`,
  });

  blueprints.push({
    index: blueprints.length,
    role: 'curriculum',
    title: labels.curriculum,
    targetWords: 560,
    focus: `Strictly in ${LANG_NAME_MAP[lang]}. Fit neatly on ONE page: a 5-6 row Markdown Curriculum Alignment Matrix linking Grade 11 Egyptian Baccalaureate syllabus units/learning outcomes to the findings gathered in this research, followed by a concise synthesis paragraph.`,
  });

  blueprints.push({
    index: blueprints.length,
    role: 'references',
    title: labels.refs,
    targetWords: 520,
    focus: `Strictly in ${LANG_NAME_MAP[lang]}. Provide a numbered list of EXACTLY 12 to 15 REAL, authentic, verifiable sources ONLY (no fabricated URLs or fake authors). Must mix: Official Egyptian Ministry of Education textbooks, Egyptian Knowledge Bank (EKB), Bibliotheca Alexandrina, peer-reviewed journals, real academic books (author, year, title, publisher), and official institutions (e.g., UNESCO, WHO, official ministry portals).`,
  });

  return blueprints;
}

const app = express();
app.use(express.json({ limit: '25mb' }));

// Basic security headers (avoid X-Frame-Options because AI Studio uses iframe preview)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, status: 'ready' });
});

// Phone + password authentication helper endpoints (scrypt salted hashes + Firestore persistence + Firebase Custom Token)
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const fullName = sanitizeText(req.body?.fullName, 120);
    const phone = sanitizeText(req.body?.phone, 20).replace(/\s+/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).' });
      return;
    }
    if (!EGYPT_PHONE_REGEX.test(phone)) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال رقم هاتف مصري صحيح يبدأ بـ 01.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ ok: false, error: 'كلمة المرور يجب أن لا تقل عن 6 أحرف أو أرقام.' });
      return;
    }

    const existing =
      phone === ADMIN_PHONE_1 || phone === ADMIN_PHONE_2 ? null : await getPhoneAccount(phone);

    if (phone === ADMIN_PHONE_1 || phone === ADMIN_PHONE_2 || existing) {
      res.status(409).json({ ok: false, error: 'هذا الرقم مسجل بالفعل، يمكنك تسجيل الدخول مباشرة.' });
      return;
    }

    const { salt, hash } = hashPassword(password);
    await savePhoneAccount({ phone, name: fullName, salt, hash });

    const uid = `phone_${phone}`;
    const token = signSession({ uid, phone, name: fullName, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
    const customToken = await createFirebaseCustomToken(uid, {
      phone,
      fullName,
      authProvider: 'phone',
    });
    res.json({
      ok: true,
      token,
      customToken,
      user: { uid, fullName, phone, authProvider: 'phone', note: PHONE_ACCOUNT_NOTE },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ ok: false, error: 'تعذر إنشاء الحساب مؤقتاً، يرجى المحاولة مرة أخرى.' });
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const phone = sanitizeText(req.body?.phone, 20).replace(/\s+/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!EGYPT_PHONE_REGEX.test(phone)) {
      res.status(400).json({ ok: false, error: 'يرجى إدخال رقم هاتف مصري صحيح.' });
      return;
    }

    const isAdmin1 = phone === ADMIN_PHONE_1;
    const isAdmin2 = phone === ADMIN_PHONE_2;
    const envAdmin2Pass = process.env.ADMIN_2_PASSWORD || '';
    const admin2PassMatches =
      isAdmin2 &&
      Boolean(password) &&
      (envAdmin2Pass
        ? password.length === envAdmin2Pass.length &&
          crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdmin2Pass))
        : verifyPassword(password, ADMIN_2_FALLBACK_SALT, ADMIN_2_FALLBACK_HASH));

    if (admin2PassMatches) {
      const uid = `admin_phone_${phone}`;
      const token = signSession({ uid, phone, name: 'الإدارة', exp: Date.now() + 1000 * 60 * 60 * 24 });
      const customToken = await createFirebaseCustomToken(uid, {
        phone,
        fullName: 'الإدارة',
        isAdmin: true,
        authProvider: 'phone',
      });
      res.json({
        ok: true,
        token,
        customToken,
        user: { uid, fullName: 'الإدارة', phone, authProvider: 'phone', isAdmin: true },
      });
      return;
    }

    const account = await getPhoneAccount(phone);
    if (!account || !password || !verifyPassword(password, account.salt, account.hash)) {
      if (isAdmin1 || isAdmin2) {
        res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول بحساب Google المعتمد أو التحقق من بيانات الدخول.',
        });
        return;
      }
      res.status(401).json({ ok: false, error: 'رقم الهاتف أو كلمة المرور غير صحيحة.' });
      return;
    }

    const uid = `phone_${account.phone}`;
    const token = signSession({ uid, phone: account.phone, name: account.name, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
    const customToken = await createFirebaseCustomToken(uid, {
      phone: account.phone,
      fullName: account.name,
      authProvider: 'phone',
    });
    res.json({
      ok: true,
      token,
      customToken,
      user: { uid, fullName: account.name, phone: account.phone, authProvider: 'phone', isAdmin: false },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ ok: false, error: 'تعذر تسجيل الدخول مؤقتاً، يرجى المحاولة مرة أخرى.' });
  }
});

app.post('/api/auth/me', (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
  const verified = verifySession(token);
  if (!verified) {
    res.status(401).json({ ok: false });
    return;
  }
  res.json({ ok: true, user: verified });
});

app.post('/api/research/suggest-questions', async (req: Request, res: Response) => {
  try {
    const researchTitle = sanitizeText(req.body?.researchTitle, 240);
    const mainQuestion = sanitizeText(req.body?.mainQuestion, 300);
    const subjectLabel = sanitizeText(req.body?.subjectLabel, 120);
    const educationSystem = req.body?.educationSystem === 'languages' ? 'مدارس اللغات' : 'المدارس الحكومية';
    const language = normalizeLanguage(req.body?.language);
    const count = Math.min(5, Math.max(3, Number(req.body?.count) || 3));
    const senderPhone = sanitizeText(req.body?.senderPhone, 20);
    const hasReceipt = Boolean(req.body?.hasReceipt);

    if (researchTitle.length < 4 || !hasReceipt || !EGYPT_PHONE_REGEX.test(senderPhone)) {
      res.status(400).json({
        ok: false,
        error: 'يرجى إدخال عنوان البحث ورفع صورة إثبات التحويل وإدخال رقم الهاتف المحوّل منه أولاً.',
      });
      return;
    }

    const attempts = buildModelAttempts(undefined, DEFAULT_TEXT_MODEL);
    if (attempts.length === 0) {
      res.status(503).json({
        ok: false,
        error: 'تعذر تجهيز الاقتراحات في الوقت الحالي. يمكنك كتابة الأسئلة الفرعية يدوياً والمواصلة.',
      });
      return;
    }

    const targetLang = LANG_NAME_MAP[language];
    const prompt = [
      `You are helping a 2nd-year Egyptian Baccalaureate student (${educationSystem}) divide a group research project into ${count} distinct, focused sub-questions.`,
      `Subject: ${subjectLabel}`,
      `Research Title: ${researchTitle}`,
      mainQuestion ? `Main Research Question: ${mainQuestion}` : '',
      `Write EXACTLY ${count} sub-questions strictly in ${targetLang}.`,
      `Make them natural, age-appropriate for an ambitious high school student, non-overlapping, and directly tied to the research title.`,
      `Return ONLY a JSON array of ${count} strings.`,
    ]
      .filter(Boolean)
      .join('\n');

    let rawText = '[]';
    let lastErr: unknown = null;
    for (const attempt of attempts) {
      const ai = createGenAIClient(attempt.apiKey);
      if (!ai) continue;
      try {
        const interaction = await ai.interactions.create({
          model: attempt.model,
          input: prompt,
          system_instruction: `Output ONLY valid JSON matching the requested schema. Language must strictly be ${targetLang}.`,
          generation_config: { thinking_level: attempt.thinkingLevel, max_output_tokens: 2048 },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'array',
              items: { type: 'string' },
            },
          },
          store: false,
        });
        rawText = interaction.output_text?.trim() || '[]';
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (isRetryableModelError(err)) continue;
        throw err;
      }
    }

    if (lastErr) {
      throw lastErr;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = [];
    }

    const questions = Array.isArray(parsed)
      ? parsed.map((q) => sanitizeText(q, 240)).filter(Boolean).slice(0, count)
      : [];

    if (questions.length === 0) {
      res.status(502).json({
        ok: false,
        error: 'تعذر توليد الاقتراحات الآن، يرجى المحاولة مرة أخرى أو كتابة الأسئلة يدوياً.',
      });
      return;
    }

    res.json({ ok: true, questions });
  } catch {
    res.status(500).json({
      ok: false,
      error: 'تعذر تجهيز الاقتراحات حالياً، يمكنك إعادة المحاولة لاحقاً أو كتابة الأسئلة مباشرة.',
    });
  }
});

app.post('/api/research/blueprint', (req: Request, res: Response) => {
  const language = normalizeLanguage(req.body?.language);
  const rawMembers = Array.isArray(req.body?.members) ? req.body.members : [];
  const members = rawMembers.slice(0, 5).map((m: Record<string, unknown>, idx: number) => ({
    name: sanitizeText(m?.name, 120) || `Student ${idx + 1}`,
    subQuestion: sanitizeText(m?.subQuestion, 300),
  }));
  const sections = getSectionBlueprints(language, members);
  res.json({ ok: true, sections });
});

function buildSectionPrompts(
  params: {
    educationSystem: string;
    schoolName: string;
    subjectLabel: string;
    researchTitle: string;
    mainQuestion: string;
    language: LangCode;
    sectionIndex: number;
    members: Array<{ name: string; subQuestion: string }>;
  }
) {
  const allBlueprints = getSectionBlueprints(params.language, params.members);
  const safeIdx = Math.max(0, Math.min(allBlueprints.length - 1, params.sectionIndex));
  const blueprint = allBlueprints[safeIdx];
  const targetLang = LANG_NAME_MAP[params.language];
  const systemInstruction = [
    `You are writing ONE cohesive section of a 25–30 page Egyptian Baccalaureate (الصف الثاني الثانوي بنظام البكالوريا المصرية) student research paper.`,
    `Write strictly in ${targetLang}.`,
    `CRITICAL AUTHENTIC STUDENT VOICE: Write with the mind, clarity, curiosity, and natural phrasing of a bright, hardworking Egyptian high school / Baccalaureate student doing the research themselves — NOT an AI or overly dramatic professor.`,
    params.language === 'ar'
      ? `STRICT STANDARD ARABIC & SPELLING RULE: Write 100% in simple, clean Modern Standard Arabic (فصحى بسيطة وسلسة). ABSOLUTELY FORBIDDEN to use ANY Egyptian colloquial dialect words such as: هيتسببوا, مبقاش, بقه, بقى, عشان, علشان, كده, كدا, بتاع, بتوع, اللي, هيكون, هتكون, مش, أوي, دلوقتي, برضو, جامد, خالص, يعني إيه. Proofread every single Arabic word carefully to avoid typos such as (اختبار instead of اختيار, رقة instead of دقة, خلو instead of خلق, الرحمي instead of الرقمي, البحطي instead of البحثي, جورة instead of جودة, مارة instead of مادة, ندروسها instead of ندرسها).`
      : '',
    `ZERO GARBAGE TOKENS RULE: NEVER emit stray HTML tags, random Latin words, partial tokens, or corrupted prefixes/badges anywhere in headings or paragraphs (never emit strings like "small", "simall", "animall", "التحمل القما", "التسجيل الرقم"). Finish the final sentence cleanly with proper punctuation.`,
    `Connect ideas to real examples from a student's study life, school labs, daily observations in Egypt, and classroom discussions.`,
    `STRICTLY FORBIDDEN AI CLICHÉS: NEVER use hollow filler phrases like "في عصرنا الحالي", "مما لا شك فيه", "يشهد العالم ثورة هائلة", "يُعد هذا الموضوع من أهم المواضيع", "في الختام يمكننا القول", "وفي ضوء ما سبق", "بناءً على ما تقدم", "نستخلص من ذلك كله", "في هذا الصدد", "it is worth noting", "in today's fast-paced world", "delve into", "tapestry", "realm", "plays a crucial role", or repeated intro templates.`,
    `Never mention AI, prompts, models, word counts, or formatting instructions.`,
    `Formatting rules: Use clean Markdown headings (###), well-paced natural paragraphs (3–5 sentences each), focused bullets, and clean Markdown tables when requested. Do NOT wrap output in code fences.`,
    `Target length: Write substantively around ${blueprint.targetWords} words (minimum ${Math.floor(blueprint.targetWords * 0.85)} words) with zero fluff so every PDF page looks balanced and full. Complete every item and sentence fully without stopping mid-word.`,
  ].filter(Boolean).join(' ');

  const prompt = [
    `Research Metadata:`,
    `- School System: ${params.educationSystem}`,
    `- School: ${params.schoolName || 'مدرسة ثانوية'}`,
    `- Subject: ${params.subjectLabel}`,
    `- Research Title: ${params.researchTitle}`,
    `- Main Research Question: ${params.mainQuestion}`,
    `- Group Members (${params.members.length}): ${params.members.map((m, i) => `${i + 1}. ${m.name}${m.subQuestion ? ` (${m.subQuestion})` : ''}`).join(' | ')}`,
    ``,
    `Write Section ${safeIdx + 1} of ${allBlueprints.length}:`,
    `Title: ${blueprint.title}`,
    blueprint.studentName ? `Assigned Student: ${blueprint.studentName}` : '',
    blueprint.subQuestion ? `Assigned Sub-Question: ${blueprint.subQuestion}` : '',
    `Instructions:\n${blueprint.focus}`,
    `Begin directly with the section content using ### subheadings (do NOT repeat the section title as an H1 or H2).`,
  ].filter(Boolean).join('\n');

  return { blueprint, systemInstruction, prompt };
}

app.post('/api/research/generate-section-stream', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: Record<string, unknown>) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const overrideApiKey = sanitizeText(req.body?.overrideApiKey, 300);
    const requestedModel = sanitizeText(req.body?.modelName, 100) || DEFAULT_TEXT_MODEL;
    const subjectLabel = sanitizeText(req.body?.subjectLabel, 140);
    const researchTitle = sanitizeText(req.body?.researchTitle, 240);
    const mainQuestion = sanitizeText(req.body?.mainQuestion, 350);
    const schoolName = sanitizeText(req.body?.schoolName, 160);
    const educationSystem = req.body?.educationSystem === 'languages' ? 'Language Schools (مدارس اللغات)' : 'Governmental Schools (المدارس الحكومية)';
    const language = normalizeLanguage(req.body?.language);
    const sectionIndex = Math.max(0, Math.min(12, Number(req.body?.sectionIndex) || 0));
    const rawMembers = Array.isArray(req.body?.members) ? req.body.members : [];
    const members: Array<{ name: string; subQuestion: string }> = rawMembers.slice(0, 5).map((m: Record<string, unknown>, idx: number) => ({
      name: sanitizeText(m?.name, 120) || `Student ${idx + 1}`,
      subQuestion: sanitizeText(m?.subQuestion, 300),
    }));

    if (!researchTitle || !subjectLabel) {
      sendEvent('error', {
        alertCode: 'INVALID_REQUEST',
        alertMessage: 'بيانات البحث الأساسية غير مكتملة لتوليد هذا القسم.',
      });
      res.end();
      return;
    }

    const attempts = buildModelAttempts(overrideApiKey, requestedModel);
    if (attempts.length === 0) {
      sendEvent('error', {
        alertCode: 'MISSING_KEY',
        alertMessage: 'لا يوجد مفتاح API متاح حالياً في إعدادات النظام أو الخادم.',
      });
      res.end();
      return;
    }

    const { blueprint, systemInstruction, prompt } = buildSectionPrompts({
      educationSystem,
      schoolName,
      subjectLabel,
      researchTitle,
      mainQuestion,
      language,
      sectionIndex,
      members,
    });

    const minWordsRequired = Math.max(200, Math.floor(blueprint.targetWords * 0.45));
    let fullText = '';
    let modelUsed = attempts[0].model;
    let lastError: unknown = null;

    for (let idx = 0; idx < attempts.length; idx++) {
      const attempt = attempts[idx];
      const ai = createGenAIClient(attempt.apiKey);
      if (!ai) continue;

      modelUsed = attempt.model;
      fullText = '';
      sendEvent('start', {
        sectionIndex,
        title: blueprint.title,
        targetWords: blueprint.targetWords,
        model: attempt.model,
      });

      try {
        const stream = await ai.interactions.create({
          model: attempt.model,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: attempt.thinkingLevel, max_output_tokens: 6144 },
          stream: true,
          store: false,
        });

        for await (const event of stream) {
          if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
            fullText += event.delta.text;
            sendEvent('delta', {
              text: event.delta.text,
              sectionWords: countWords(fullText),
            });
          }
        }

        const actualWords = countWords(fullText);
        if (actualWords >= minWordsRequired) {
          lastError = null;
          break;
        }
        lastError = new Error(`TRUNCATED_OUTPUT (${actualWords}/${minWordsRequired} words)`);
        const nextAttempt = attempts[idx + 1];
        if (nextAttempt) {
          sendEvent('fallback', {
            from: attempt.model,
            to: nextAttempt.model,
            reason: `تم استلام نص غير مكتمل (${actualWords} كلمة)، جاري إعادة التوليد تلقائياً لضمان اكتمال القسم...`,
          });
          continue;
        }
      } catch (err) {
        lastError = err;
        const nextAttempt = attempts[idx + 1];
        if (isRetryableModelError(err) && nextAttempt) {
          const reason = nextAttempt.usingServerFallback && !attempt.usingServerFallback
            ? 'تعذر استخدام المفتاح المخصص مع هذا النموذج، جاري المتابعة تلقائياً عبر المفتاح الافتراضي للخادم.'
            : `حدث ضغط مؤقت على (${attempt.model})، جاري إعادة المحاولة تلقائياً...`;
          sendEvent('fallback', {
            from: attempt.model,
            to: nextAttempt.model,
            reason,
          });
          continue;
        }
        break;
      }
    }

    const content = fullText.trim();
    const actualWords = countWords(content);
    if (!content || actualWords < minWordsRequired) {
      if (lastError) {
        const classified = classifyGeminiError(lastError, modelUsed);
        sendEvent('error', { alertCode: classified.code, alertMessage: classified.adminMessage });
      } else {
        sendEvent('error', {
          alertCode: 'TRUNCATED_OUTPUT',
          alertMessage: `عاد القسم رقم ${sectionIndex + 1} بمحتوى ناقص (${actualWords} كلمة فقط).`,
        });
      }
      res.end();
      return;
    }

    sendEvent('done', {
      section: {
        sectionIndex,
        title: blueprint.title,
        content,
        language,
        wordCount: actualWords,
        modelUsed,
      },
    });
    res.end();
  } catch (error) {
    const classified = classifyGeminiError(error);
    sendEvent('error', { alertCode: classified.code, alertMessage: classified.adminMessage });
    res.end();
  }
});

app.post('/api/research/generate-section', async (req: Request, res: Response) => {
  try {
    const overrideApiKey = sanitizeText(req.body?.overrideApiKey, 300);
    const requestedModel = sanitizeText(req.body?.modelName, 100) || DEFAULT_TEXT_MODEL;
    const subjectLabel = sanitizeText(req.body?.subjectLabel, 140);
    const researchTitle = sanitizeText(req.body?.researchTitle, 240);
    const mainQuestion = sanitizeText(req.body?.mainQuestion, 350);
    const schoolName = sanitizeText(req.body?.schoolName, 160);
    const educationSystem = req.body?.educationSystem === 'languages' ? 'Language Schools (مدارس اللغات)' : 'Governmental Schools (المدارس الحكومية)';
    const language = normalizeLanguage(req.body?.language);
    const sectionIndex = Math.max(0, Math.min(12, Number(req.body?.sectionIndex) || 0));
    const rawMembers = Array.isArray(req.body?.members) ? req.body.members : [];
    const members: Array<{ name: string; subQuestion: string }> = rawMembers.slice(0, 5).map((m: Record<string, unknown>, idx: number) => ({
      name: sanitizeText(m?.name, 120) || `Student ${idx + 1}`,
      subQuestion: sanitizeText(m?.subQuestion, 300),
    }));

    if (!researchTitle || !subjectLabel) {
      res.status(400).json({
        ok: false,
        alertCode: 'INVALID_REQUEST',
        alertMessage: 'بيانات البحث الأساسية غير مكتملة لتوليد هذا القسم.',
      });
      return;
    }

    const attempts = buildModelAttempts(overrideApiKey, requestedModel);
    if (attempts.length === 0) {
      res.status(503).json({
        ok: false,
        alertCode: 'MISSING_KEY',
        alertMessage: 'لا يوجد مفتاح API متاح حالياً في إعدادات النظام أو الخادم.',
      });
      return;
    }

    const { blueprint, systemInstruction, prompt } = buildSectionPrompts({
      educationSystem,
      schoolName,
      subjectLabel,
      researchTitle,
      mainQuestion,
      language,
      sectionIndex,
      members,
    });

    const minWordsRequired = Math.max(200, Math.floor(blueprint.targetWords * 0.45));
    let content = '';
    let modelUsed = attempts[0].model;
    let lastError: unknown = null;

    for (const attempt of attempts) {
      const ai = createGenAIClient(attempt.apiKey);
      if (!ai) continue;
      modelUsed = attempt.model;
      try {
        const interaction = await ai.interactions.create({
          model: attempt.model,
          input: prompt,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: attempt.thinkingLevel, max_output_tokens: 6144 },
          store: false,
        });
        content = (interaction.output_text || '').trim();
        const actualWords = countWords(content);
        if (actualWords >= minWordsRequired) {
          lastError = null;
          break;
        }
        lastError = new Error(`TRUNCATED_OUTPUT (${actualWords}/${minWordsRequired} words)`);
      } catch (err) {
        lastError = err;
        if (isRetryableModelError(err)) continue;
        throw err;
      }
    }

    const actualWords = countWords(content);
    if (!content || actualWords < minWordsRequired) {
      if (lastError && lastError instanceof Error && !lastError.message.startsWith('TRUNCATED_OUTPUT')) {
        const classified = classifyGeminiError(lastError, modelUsed);
        res.status(502).json({
          ok: false,
          alertCode: classified.code,
          alertMessage: classified.adminMessage,
        });
        return;
      }
      res.status(502).json({
        ok: false,
        alertCode: 'TRUNCATED_OUTPUT',
        alertMessage: `عاد القسم رقم ${sectionIndex + 1} بمحتوى ناقص (${actualWords} كلمة فقط).`,
      });
      return;
    }

    res.json({
      ok: true,
      section: {
        sectionIndex,
        title: blueprint.title,
        content,
        language,
        wordCount: actualWords,
        modelUsed,
      },
    });
  } catch (error) {
    const classified = classifyGeminiError(error);
    res.status(502).json({
      ok: false,
      alertCode: classified.code,
      alertMessage: classified.adminMessage,
    });
  }
});

app.post('/api/research/analyze-pdf-session2', async (req: Request, res: Response) => {
  try {
    const pdfBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64 : '';
    const overrideApiKey = sanitizeText(req.body?.overrideApiKey, 300);

    if (!pdfBase64 || pdfBase64.length < 100) {
      res.status(400).json({ ok: false, error: 'يرجى رفع ملف PDF صالح.' });
      return;
    }

    const cleanBase64 = pdfBase64.includes(',') ? pdfBase64.split(',')[1] : pdfBase64;
    const pdfBuffer = Buffer.from(cleanBase64, 'base64');

    // 1. Verify secret fingerprint embedded by Ektebly PDF generator
    const rawLatin1 = pdfBuffer.toString('latin1');
    const markerMatch = rawLatin1.match(/EKTEBLY_VERIFIED_ORDER:([a-zA-Z0-9_-]+)/);
    const verifiedOrderId = markerMatch ? markerMatch[1] : null;

    if (!verifiedOrderId && !rawLatin1.includes('Ektebly-PDF-Engine-v2')) {
      res.status(403).json({
        ok: false,
        error: 'هذا الملف غير صادر من منصتنا. يرجى رفع ملف PDF الخاص بالبحث الذي تم إعداده من خلال موقعنا فقط.',
      });
      return;
    }

    // 2. Extract structured Session 2 fields via gemini-3.5-flash-lite
    const attempts = buildModelAttempts(overrideApiKey, DEFAULT_TEXT_MODEL);
    if (attempts.length === 0) {
      res.status(503).json({
        ok: false,
        error: 'لا يوجد مفتاح API متاح حالياً لتحليل الملف.',
      });
      return;
    }

    const prompt = [
      'Extract the research project details from this PDF document strictly as a JSON object.',
      'Return ONLY valid JSON with these exact keys:',
      '{',
      '  "researchTitle": "string",',
      '  "mainQuestion": "string",',
      '  "subjectLabel": "string",',
      '  "language": "ar" or "en",',
      '  "schoolName": "string",',
      '  "educationalAdmin": "string",',
      '  "teacherName": "string",',
      '  "groupName": "string",',
      '  "members": [{ "name": "string", "subQuestion": "string" }],',
      '  "sources": [{ "title": "string", "url": "string" }]',
      '}',
    ].join('\n');

    let rawText = '{}';
    let lastErr: unknown = null;

    for (const attempt of attempts) {
      const ai = createGenAIClient(attempt.apiKey);
      if (!ai) continue;
      try {
        const response = await ai.models.generateContent({
          model: attempt.model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    mimeType: 'application/pdf',
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          config: {
            responseMimeType: 'application/json',
          },
        });
        rawText = (response.text || '{}').trim();
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (isRetryableModelError(err)) continue;
        throw err;
      }
    }

    if (lastErr) {
      throw lastErr;
    }

    let extracted: Record<string, unknown> = {};
    try {
      extracted = JSON.parse(rawText);
    } catch {
      extracted = {};
    }

    res.json({
      ok: true,
      verifiedOrderId: verifiedOrderId || 'VERIFIED',
      data: extracted,
    });
  } catch (err) {
    const classified = classifyGeminiError(err);
    res.status(502).json({
      ok: false,
      error: classified.adminMessage,
    });
  }
});

async function startServer() {
  if (!process.env.VERCEL) {
    if (!IS_PROD) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.sendFile(indexFile);
        } else {
          res.status(404).send('Build not found.');
        }
      });
    }

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Ektebly server running on http://localhost:${PORT}`);
    });
  }
}

void startServer();

export default app;
