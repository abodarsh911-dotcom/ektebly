export type SubjectLanguage = 'ar' | 'en' | 'fr' | 'de' | 'it' | 'es';
export type EducationSystem = 'governmental' | 'languages';
export type PackageType = 'single' | 'bundle4';
export type PaymentMethod = 'vodafone_cash' | 'instapay';
export type OrderStatus = 'pending_review' | 'preparing' | 'completed' | 'rejected';

export interface SubjectDefinition {
  id: string;
  label: string;
  language: SubjectLanguage;
  direction: 'rtl' | 'ltr';
  category: 'core_ar' | 'core_en' | 'languages';
}

export interface ResearchMember {
  id: string;
  name: string;
  subQuestion: string;
}

export type BaccalaureateTrackId = 'medicine' | 'engineering' | 'business' | 'arts';

export interface ResearchOrderItem {
  subjectId: string;
  subjectLabel: string;
  language: SubjectLanguage;
  researchTitle: string;
  mainQuestion: string;
  wordCountTarget?: number;
  trackId?: BaccalaureateTrackId;
  trackLabel?: string;
  memberSubQuestions?: string[];
}

export interface ResearchOrder {
  id: string;
  ownerId: string;
  studentName: string;
  studentContact?: string;
  packageType: PackageType;
  priceEgp: number;
  originalPriceEgp: number;
  educationSystem: EducationSystem;
  schoolName: string;
  educationalAdmin: string;
  teacherName?: string;
  groupName?: string;
  startDate?: string;
  dueDate?: string;
  paymentMethod: PaymentMethod;
  senderPhone: string;
  receiptRef?: string;
  status: OrderStatus;
  hasGenerationAlert?: boolean;
  customPdfUrl?: string;
  subjectsCount: number;
  primaryTitle: string;
  primarySubject: string;
  primaryLanguage: SubjectLanguage;
  items: ResearchOrderItem[];
  members: ResearchMember[];
  adminNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  fullName: string;
  phone?: string;
  email?: string;
  authProvider: 'google' | 'phone';
  ordersCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResearchSection {
  id: string;
  orderId: string;
  ownerId: string;
  subjectIndex: number;
  sectionIndex: number;
  title: string;
  content: string;
  language: SubjectLanguage;
  wordCount: number;
  createdAt?: unknown;
}

export interface PaymentSettings {
  vodafoneCash: string;
  instapay: string;
  updatedAt?: unknown;
}

export interface AdminApiConfig {
  apiKey?: string;
  keyTier: 'free' | 'paid' | 'server_default';
  modelName?: string;
  updatedAt?: unknown;
}

export interface SystemAlert {
  id: string;
  orderId: string;
  subject: string;
  code: string;
  message: string;
  resolved: boolean;
  createdAt?: unknown;
}

export interface PricingSettings {
  singlePrice: number;
  singleOldPrice: number;
  bundle4Price: number;
  bundle4OldPrice: number;
  updatedAt?: unknown;
}

export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  singlePrice: 40,
  singleOldPrice: 50,
  bundle4Price: 175,
  bundle4OldPrice: 210,
};

export interface PricingTier {
  id: PackageType;
  title: string;
  subtitle: string;
  priceEgp: number;
  originalPriceEgp: number;
  subjectsCount: number;
}

export const PRICING_TIERS: Record<PackageType, PricingTier> = {
  single: {
    id: 'single',
    title: 'مادة واحدة',
    subtitle: 'بحث متكامل من 5500 إلى 6000 كلمة شامل استمارات الوزارة',
    priceEgp: DEFAULT_PRICING_SETTINGS.singlePrice,
    originalPriceEgp: DEFAULT_PRICING_SETTINGS.singleOldPrice,
    subjectsCount: 1,
  },
  bundle4: {
    id: 'bundle4',
    title: 'باكج البكالوريا (4 مواد)',
    subtitle: 'أربعة أبحاث كاملة لصفوف البكالوريا المصرية بسعر مخفض',
    priceEgp: DEFAULT_PRICING_SETTINGS.bundle4Price,
    originalPriceEgp: DEFAULT_PRICING_SETTINGS.bundle4OldPrice,
    subjectsCount: 4,
  },
};

// ===== المكتبة الرقمية =====
export type LibraryOrderStatus = 'pending' | 'approved' | 'rejected';

export interface LibraryBook {
  id: string;
  title: string;
  description?: string;
  priceEgp: number;
  pdfUrl: string;
  coverUrl?: string;
  createdAt?: unknown;
}

export interface LibraryOrder {
  id: string;
  bookId: string;
  bookTitle: string;
  priceEgp: number;
  ownerId: string;
  studentName: string;
  studentContact?: string;
  paymentMethod: PaymentMethod;
  senderPhone: string;
  status: LibraryOrderStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const WHATSAPP_SUPPORT_NUMBER = '01278587614';
export const WHATSAPP_SUPPORT_URL = 'https://wa.me/201278587614';
