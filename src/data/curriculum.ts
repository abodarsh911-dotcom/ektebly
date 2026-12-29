import { EducationSystem, SubjectDefinition, SubjectLanguage } from '../types';

export interface SubjectCategoryGroup {
  id: 'core_ar' | 'core_en' | 'languages';
  title: string;
  subjects: SubjectDefinition[];
}

const LANGUAGE_SUBJECTS: SubjectDefinition[] = [
  { id: 'lang_ar', label: 'اللغة العربية', language: 'ar', direction: 'rtl', category: 'languages' },
  { id: 'lang_en', label: 'English Language', language: 'en', direction: 'ltr', category: 'languages' },
  { id: 'lang_fr', label: 'Langue Française', language: 'fr', direction: 'ltr', category: 'languages' },
  { id: 'lang_de', label: 'Deutsche Sprache', language: 'de', direction: 'ltr', category: 'languages' },
  { id: 'lang_it', label: 'Lingua Italiana', language: 'it', direction: 'ltr', category: 'languages' },
  { id: 'lang_es', label: 'Lengua Española', language: 'es', direction: 'ltr', category: 'languages' },
];

export const EDUCATION_SYSTEM_CATALOG: Record<EducationSystem, {
  label: string;
  description: string;
  groups: SubjectCategoryGroup[];
}> = {
  governmental: {
    label: 'المدارس الحكومية',
    description: 'المواد الأساسية بالعربية، وقسم اللغات بلغة كل مادة.',
    groups: [
      {
        id: 'core_ar',
        title: 'باقي المواد (بالعربية)',
        subjects: [
          { id: 'gov_history', label: 'التاريخ', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_physics', label: 'الفيزياء', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_math', label: 'الرياضيات', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_chemistry', label: 'الكيمياء', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_prog_ai', label: 'البرمجة والذكاء الاصطناعي', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_accounting', label: 'المحاسبة', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_business', label: 'إدارة الأعمال', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'gov_psych', label: 'علم النفس والاجتماع', language: 'ar', direction: 'rtl', category: 'core_ar' },
        ],
      },
      {
        id: 'languages',
        title: 'قسم اللغات (تُكتب كل لغة بلغتها)',
        subjects: LANGUAGE_SUBJECTS,
      },
    ],
  },
  languages: {
    label: 'مدارس اللغات',
    description: 'المواد العلمية والتجارية بالإنجليزية، والإنسانية بالعربية، وقسم اللغات.',
    groups: [
      {
        id: 'core_en',
        title: 'مواد بالإنجليزية',
        subjects: [
          { id: 'lang_math', label: 'Mathematics', language: 'en', direction: 'ltr', category: 'core_en' },
          { id: 'lang_physics', label: 'Physics', language: 'en', direction: 'ltr', category: 'core_en' },
          { id: 'lang_chemistry', label: 'Chemistry', language: 'en', direction: 'ltr', category: 'core_en' },
          { id: 'lang_prog_ai', label: 'Programming and Artificial Intelligence', language: 'en', direction: 'ltr', category: 'core_en' },
          { id: 'lang_accounting', label: 'Accounting', language: 'en', direction: 'ltr', category: 'core_en' },
          { id: 'lang_business', label: 'Business Administration', language: 'en', direction: 'ltr', category: 'core_en' },
        ],
      },
      {
        id: 'core_ar',
        title: 'مواد بالعربية',
        subjects: [
          { id: 'ls_history', label: 'التاريخ', language: 'ar', direction: 'rtl', category: 'core_ar' },
          { id: 'ls_psych', label: 'علم النفس والاجتماع', language: 'ar', direction: 'rtl', category: 'core_ar' },
        ],
      },
      {
        id: 'languages',
        title: 'قسم اللغات (تُكتب كل لغة بلغتها)',
        subjects: LANGUAGE_SUBJECTS,
      },
    ],
  },
};

export function findSubjectById(system: EducationSystem, id: string): SubjectDefinition | undefined {
  const groups = EDUCATION_SYSTEM_CATALOG[system].groups;
  for (const g of groups) {
    const found = g.subjects.find((s) => s.id === id);
    if (found) return found;
  }
  return undefined;
}

export function getLanguageDisplayName(lang: SubjectLanguage): string {
  const map: Record<SubjectLanguage, string> = {
    ar: 'العربية',
    en: 'English',
    fr: 'Français',
    de: 'Deutsch',
    it: 'Italiano',
    es: 'Español',
  };
  return map[lang];
}

export function getLanguageDirection(lang: SubjectLanguage): 'rtl' | 'ltr' {
  return lang === 'ar' ? 'rtl' : 'ltr';
}

export interface BaccalaureateTrack {
  id: 'medicine' | 'engineering' | 'business' | 'arts';
  title: string;
  shortDesc: string;
  electiveLabel: string;
  /** Subject IDs offered as the 4th elective specialization subject per education system */
  electiveSubjectIds: Record<'governmental' | 'languages', string[]>;
  /** When true (Arts & Humanities), also lets student choose a 2nd foreign language as the 4th subject */
  allowsSecondForeignLanguage?: boolean;
}

export const FOREIGN_LANGUAGE_IDS = ['lang_en', 'lang_fr', 'lang_de', 'lang_it', 'lang_es'] as const;

export const BACCALAUREATE_TRACKS: BaccalaureateTrack[] = [
  {
    id: 'medicine',
    title: 'مسار الطب وعلوم الحياة',
    shortDesc: 'العربية، التاريخ، اللغة الأجنبية الأولى، + الرياضيات أو الفيزياء',
    electiveLabel: 'اختر المادة التخصصية الرابعة',
    electiveSubjectIds: {
      governmental: ['gov_math', 'gov_physics'],
      languages: ['lang_math', 'lang_physics'],
    },
  },
  {
    id: 'engineering',
    title: 'مسار الهندسة وعلوم الحاسب',
    shortDesc: 'العربية، التاريخ، اللغة الأجنبية الأولى، + الكيمياء أو البرمجة والذكاء الاصطناعي',
    electiveLabel: 'اختر المادة التخصصية الرابعة',
    electiveSubjectIds: {
      governmental: ['gov_chemistry', 'gov_prog_ai'],
      languages: ['lang_chemistry', 'lang_prog_ai'],
    },
  },
  {
    id: 'business',
    title: 'مسار الأعمال',
    shortDesc: 'العربية، التاريخ، اللغة الأجنبية الأولى، + المحاسبة أو إدارة الأعمال',
    electiveLabel: 'اختر المادة التخصصية الرابعة',
    electiveSubjectIds: {
      governmental: ['gov_accounting', 'gov_business'],
      languages: ['lang_accounting', 'lang_business'],
    },
  },
  {
    id: 'arts',
    title: 'مسار الآداب والفنون',
    shortDesc: 'العربية، التاريخ، اللغة الأجنبية الأولى، + علم النفس والاجتماع أو لغة أجنبية ثانية',
    electiveLabel: 'اختر المادة التخصصية الرابعة (أو لغة أجنبية ثانية)',
    electiveSubjectIds: {
      governmental: ['gov_psych'],
      languages: ['ls_psych'],
    },
    allowsSecondForeignLanguage: true,
  },
];

export function getFirstForeignLanguageOptions(system: EducationSystem): SubjectDefinition[] {
  return FOREIGN_LANGUAGE_IDS
    .map((id) => findSubjectById(system, id))
    .filter((s): s is SubjectDefinition => Boolean(s));
}

export function getTrackElectiveOptions(
  track: BaccalaureateTrack,
  system: EducationSystem,
  firstForeignLangId: string
): SubjectDefinition[] {
  const base = track.electiveSubjectIds[system]
    .map((id) => findSubjectById(system, id))
    .filter((s): s is SubjectDefinition => Boolean(s));

  if (!track.allowsSecondForeignLanguage) {
    return base;
  }

  const secondLangs = FOREIGN_LANGUAGE_IDS
    .filter((id) => id !== firstForeignLangId)
    .map((id) => findSubjectById(system, id))
    .filter((s): s is SubjectDefinition => Boolean(s));

  return [...base, ...secondLangs];
}

export function resolveTrackSubjects(
  trackId: BaccalaureateTrack['id'],
  system: EducationSystem,
  firstForeignLangId: string,
  electiveSubjectId: string
): SubjectDefinition[] {
  const track = BACCALAUREATE_TRACKS.find((t) => t.id === trackId);
  if (!track) return [];

  const arabic = findSubjectById(system, 'lang_ar');
  const history = findSubjectById(system, system === 'governmental' ? 'gov_history' : 'ls_history');
  const firstLang =
    findSubjectById(system, firstForeignLangId) || findSubjectById(system, 'lang_en');
  const electiveOptions = getTrackElectiveOptions(track, system, firstLang?.id || 'lang_en');
  const elective =
    electiveOptions.find((o) => o.id === electiveSubjectId) || electiveOptions[0];

  return [arabic, history, firstLang, elective].filter((s): s is SubjectDefinition => Boolean(s));
}

export function getMembersForOrderItem(
  members: Array<{ id: string; name: string; subQuestion: string }>,
  item?: { memberSubQuestions?: string[] }
): Array<{ id: string; name: string; subQuestion: string }> {
  if (!item?.memberSubQuestions || item.memberSubQuestions.length === 0) {
    return members;
  }
  return members.map((m, idx) => ({
    ...m,
    subQuestion: (item.memberSubQuestions?.[idx] || m.subQuestion || '').trim(),
  }));
}
