import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { ResearchOrder, ResearchOrderItem, ResearchSection, SubjectLanguage } from '../types';
import { getMembersForOrderItem } from '../data/curriculum';

// ALL inline styles strictly use classic hex/rgb colors (never Tailwind v4 oklch() tokens)
// so html2canvas renders every page cleanly with zero crashes.

const A4_WIDTH_PX = 794;
const A4_HEIGHT_PX = 1123;

// Ballpoint blue ink + Arabic Ruqaa handwriting font for ALL filled-in official form fields
const HANDWRITING_COLOR = '#15438c';
const HANDWRITING_FONT = "'Aref Ruqaa', 'IBM Plex Sans Arabic', cursive, serif";

// Clean, calm Word/PDF palette (minimalist academic styling)
const INK_DARK = '#111827';
const INK_BODY = '#1f2937';
const INK_MUTED = '#64748b';
const BORDER_LIGHT = '#cbd5e1';
const BORDER_DARK = '#334155';
const TABLE_HEADER_BG = '#f1f5f9';

interface BlockNode {
  type: 'h2' | 'h3' | 'p' | 'li' | 'table' | 'page_break';
  text?: string;
  rows?: string[][];
}

type FixRule = [RegExp, string] | [RegExp, (...args: string[]) => string];

// Arabic-safe word boundary helper (JS \b fails on Arabic letters)
const AR_PRE = '(^|[\\s،.؛:؟!(\\[{"\'«—–\\-|*])';
const AR_POST = '(?=[\\s،.؛:؟!)\\]}"\'»—–\\-|*]|$)';
function arExact(pattern: string, replacement: string): FixRule {
  return [
    new RegExp(`${AR_PRE}(?:${pattern})${AR_POST}`, 'g'),
    (_match, pre) => `${pre}${replacement}`,
  ];
}

// -----------------------------------------------------------------------------
// Text Hygiene, Spellcheck & Artifact Sanitizer
// -----------------------------------------------------------------------------
const COMMON_ARABIC_FIXES: FixRule[] = [
  [/small[\u0600-\u06FF]+/gi, ''],
  [/\bsmall\.[a-zA-Z0-9._-]+/gi, ''],
  [/\bsimall[a-zA-Z0-9._\u0600-\u06FF-]*/gi, ''],
  [/\banimall[a-zA-Z0-9._\u0600-\u06FF-]*/gi, ''],
  [/<!--[\s\S]*?-->/g, ''],
  [/الله\s+التحمل(?:\s+الرقم)?(?:\s*animall)?/gi, ''],
  [/ال\s+التسجيل\s+الرقم\s+ف(?:\s|$)/g, ' '],
  arExact('التحمل\\s+القما|التال\\.قال|الحلقة\\s+المت|المتمة|التحمل\\s+الرقم|animall', ''),
  [/^(أولاً|ثانياً|ثالثاً|رابعاً|خامساً|سادساً)\s*:\s*\1\s*:/gm, '$1:'],
  [/^([أبجدهو])\s*[-–]\s*\1\s*[-–]\s*/gm, '$1- '],
  [/^(\d+)\s*[-.)]\s*\1\s*[-.)]\s*/gm, '$1- '],
  [/(^|\s)(أولاً|ثانياً|ثالثاً|رابعاً|خامساً|سادساً)\s*:\s*\2\s*:/g, '$1$2:'],
  arExact('هيتسببوا', 'سيتسببون'),
  arExact('مبقاش', 'لم يعد'),
  arExact('بقه', 'أصبح'),
  arExact('عشان|علشان', 'من أجل'),
  arExact('كده|كدا', 'هكذا'),
  arExact('بتاع', 'الخاص بـ'),
  arExact('بتوع', 'الخاصة بـ'),
  arExact('هيكون', 'سيكون'),
  arExact('هتكون', 'ستكون'),
  arExact('دلوقتي', 'حالياً'),
  arExact('برضو', 'أيضاً'),
  arExact('أوي', 'جداً'),
  [/سبب\s+اختبار/g, 'سبب اختيار'],
  [new RegExp(`${AR_PRE}اختبار\\s+(السؤال|الموضوع|الأدوات|المجموعة|العنوان|المادة|المشروع|المراجع|المصادر)${AR_POST}`, 'g'), (_m, pre, target) => `${pre}اختيار ${target}`],
  arExact('البحطي', 'البحثي'),
  arExact('البحطية', 'البحثية'),
  [new RegExp(`${AR_PRE}(التحول|المحتوى|التعليم|التعلم|الأمن|الواقع|الفضاء|الاقتصاد|العالم|العصر|التسويق|النظام|المجال|التقدم|التطور|المجتمع)\\s+الرحمي${AR_POST}`, 'g'), (_m, pre, target) => `${pre}${target} الرقمي`],
  [new RegExp(`${AR_PRE}(التقنيات|الوسائل|الأدوات|المنصات|المهارات|البنية|البيئة|الثورة|الأنظمة|الموارد|المصادر|الخدمات)\\s+الرحمية${AR_POST}`, 'g'), (_m, pre, target) => `${pre}${target} الرقمية`],
  arExact('برقة', 'بدقة'),
  [new RegExp(`${AR_PRE}رقة\\s+(عالية|المعلومات|البيانات|النتائج|المصادر|الملاحظة|التحليل|القياس|الصياغة|الفحص)${AR_POST}`, 'g'), (_m, pre, target) => `${pre}دقة ${target}`],
  [new RegExp(`${AR_PRE}خلو\\s+(بيئة|فرص|قيمة|محتوى|توازن|جيل|وعي|ثقافة|مناخ)${AR_POST}`, 'g'), (_m, pre, target) => `${pre}خلق ${target}`],
  arExact('جورة', 'جودة'),
  arExact('مارة', 'مادة'),
  arExact('ندروسها', 'ندرسها'),
  arExact('عام\\s+223', 'عام 2023'),
  arExact('سنة\\s+223', 'سنة 2023'),
  [new RegExp(`${AR_PRE}علي\\s+(ال[\\u0600-\\u06FF]+|أن|أنه|أنها|أنهم|هذا|هذه|ذلك|تلك|ما|من|يد|مدار|مدى|سبيل|أساس|نحو|حركة|مصر|غانا|بريطانيا|فرنسا|قناة|استقلال|مستوى|كل|جميع|طلاب|دول|بعض|غير|حد|حساب|صعيد|وجه)${AR_POST}`, 'g'), (_m, pre, target) => `${pre}على ${target}`],
  arExact('الي|إلي', 'إلى'),
  [new RegExp(`${AR_PRE}اي\\s+(مدى|مدي|حال|شكل|وقت)${AR_POST}`, 'g'), (_m, pre, target) => `${pre}أي ${target === 'مدي' ? 'مدى' : target}`],
  arExact('قناه', 'قناة'),
  arExact('ازمه|أزمه', 'أزمة'),
  arExact('حركه', 'حركة'),
  arExact('لتر\\s+ى', 'لترى'),
  arExact('دول\\s+أخري', 'دول أخرى'),
  arExact('أخري', 'أخرى'),
  arExact('مسؤله', 'مسؤولة'),
  arExact('المسؤل|المسئول', 'المسؤول'),
  arExact('الذى', 'الذي'),
  arExact('التى', 'التي'),
  arExact('فى', 'في'),
  [/(^|\s)و\s+استقلال\s*$/gm, '$1والاستقلال'],
  [/\s+([،.؛:؟!])/g, '$1'],
  [/([،.؛:])\1+/g, '$1'],
];

function deduplicateConsecutiveSentences(text: string): string {
  const parts = text.split(/(?<=[.؟!])\s+/);
  const out: string[] = [];
  for (const p of parts) {
    const clean = p.trim();
    if (!clean) continue;
    if (out.length > 0 && out[out.length - 1] === clean) continue;
    out.push(clean);
  }
  return out.join(' ');
}

function sanitizeAcademicText(raw: string, keepSplitMarker = false): string {
  if (!raw) return '';
  let text = raw.replace(/\u200B|\uFEFF/g, '');
  for (const rule of COMMON_ARABIC_FIXES) {
    const [pattern, replacement] = rule;
    text =
      typeof replacement === 'string'
        ? text.replace(pattern, replacement)
        : text.replace(pattern, replacement);
  }
  if (!keepSplitMarker) {
    text = text.replace(/<!--\s*PAGE_SPLIT_FIELD_STUDY\s*-->/g, '');
  }
  text = text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.replace(/[ \t]{2,}/g, ' ').trim();
      if (!trimmed || trimmed.startsWith('|') || trimmed.startsWith('#')) return trimmed;
      return deduplicateConsecutiveSentences(trimmed);
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

const FEMALE_FIRST_NAMES = new Set([
  'سارة', 'ساره', 'مريم', 'فاطمة', 'فاطمه', 'حبيبة', 'حبيبه', 'آية', 'اية', 'ايه',
  'وعد', 'نور', 'نورهان', 'ندى', 'ندي', 'هدى', 'هدي', 'منة', 'منه', 'ملك',
  'منى', 'مني', 'ريم', 'سلمى', 'سلمي', 'رضوى', 'رضوي', 'خلود', 'إسراء', 'اسراء',
  'هاجر', 'دنيا', 'زينب', 'رنا', 'مي', 'أميرة', 'اميرة', 'هبة', 'هبه', 'آلاء',
  'الاء', 'شيماء', 'دينا', 'يمنى', 'يمني', 'شهد', 'فرح', 'بسملة', 'بسمله', 'رحمة',
  'رحمه', 'أروى', 'اروى', 'تقى', 'تقي', 'جنى', 'جني', 'لين', 'تسنيم', 'سما',
  'حنين', 'كنزي', 'ميار', 'يارا', 'ياسمين', 'اسماء', 'أسماء', 'علياء',
  'نهى', 'نهي', 'نجوى', 'نجوي', 'عبير', 'ايمان', 'إيمان', 'وفاء', 'صفاء',
  'دعاء', 'ولاء', 'هناء', 'رانيا', 'سهيلة', 'سهيله', 'رودينا', 'جوري', 'كارما',
]);

function getPreparedByLabel(studentName: string, isAr: boolean): string {
  if (!isAr) return 'Prepared by:';
  const firstToken = (studentName || '').trim().split(/\s+/)[0] || '';
  if (FEMALE_FIRST_NAMES.has(firstToken) || firstToken.endsWith('ة')) {
    return 'إعداد الطالبة:';
  }
  return 'إعداد الطالب:';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInlineMarkdown(raw: string): string {
  const cleaned = sanitizeAcademicText(raw, false);
  return escapeHtml(cleaned).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function parseMarkdownToBlocks(markdown: string): BlockNode[] {
  const cleaned = sanitizeAcademicText(markdown, true);
  const lines = cleaned.split(/\r?\n/);
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    if (line.includes('PAGE_SPLIT_FIELD_STUDY')) {
      blocks.push({ type: 'page_break' });
      i++;
      continue;
    }

    if (line.startsWith('|') && line.endsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cur = lines[i].trim();
        if (!/^\|[\s\-:|]+\|$/.test(cur)) {
          tableLines.push(cur);
        }
        i++;
      }
      if (tableLines.length > 0) {
        const rows = tableLines.map((row) =>
          row
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim())
        );
        blocks.push({ type: 'table', rows });
      }
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push({ type: 'h3', text: sanitizeAcademicText(line.slice(4).trim(), false) });
    } else if (line.startsWith('## ')) {
      blocks.push({ type: 'h2', text: sanitizeAcademicText(line.slice(3).trim(), false) });
    } else if (line.startsWith('# ')) {
      blocks.push({ type: 'h2', text: sanitizeAcademicText(line.slice(2).trim(), false) });
    } else if (/^([-*•]|\d+[.)])\s+/.test(line)) {
      blocks.push({ type: 'li', text: line.replace(/^([-*•]|\d+[.)])\s+/, '').trim() });
    } else {
      const paraParts = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !lines[i].trim().includes('PAGE_SPLIT_FIELD_STUDY') &&
        !lines[i].trim().startsWith('#') &&
        !lines[i].trim().startsWith('|') &&
        !/^([-*•]|\d+[.)])\s+/.test(lines[i].trim())
      ) {
        paraParts.push(lines[i].trim());
        i++;
      }
      const joined = deduplicateConsecutiveSentences(paraParts.join(' '));
      if (joined) blocks.push({ type: 'p', text: joined });
      continue;
    }
    i++;
  }

  return blocks;
}

function getFontStack(lang: SubjectLanguage): string {
  return lang === 'ar'
    ? "'IBM Plex Sans Arabic', 'Cairo', Tahoma, Arial, sans-serif"
    : "'Cairo', 'IBM Plex Sans Arabic', Georgia, serif";
}

function handSpan(
  text: string,
  dir: 'rtl' | 'ltr' = 'rtl',
  sizePt: 'lg' | 'md' | 'sm' = 'lg',
  preserveProperName = false
): string {
  const cleaned = preserveProperName
    ? (text || '').replace(/\u200B|\uFEFF/g, '').replace(/\s+/g, ' ').trim()
    : sanitizeAcademicText(text, false);
  if (!cleaned) return '';
  const useRuqaa = dir === 'rtl';
  const fontSize = useRuqaa
    ? sizePt === 'lg'
      ? '16.5pt'
      : sizePt === 'md'
        ? '15.5pt'
        : '14pt'
    : sizePt === 'lg'
      ? '11.5pt'
      : '10.4pt';

  return `<span dir="${dir}" style="font-family:${useRuqaa ? HANDWRITING_FONT : "'Cairo', Georgia, serif"}; color:${HANDWRITING_COLOR}; font-size:${fontSize}; font-weight:${useRuqaa ? '400' : '600'}; line-height:1.5; word-break:break-word;">${escapeHtml(cleaned)}</span>`;
}

function renderOfficialFormHeader(isAr: boolean): string {
  if (isAr) {
    return `
      <div style="text-align:center; font-size:12px; line-height:1.6; color:${INK_DARK}; font-weight:700; margin-bottom:6px;">
        <div>أول دفعة لنظام البكالوريا المصرية - الصف الثاني</div>
        <div>النشاط التطبيقي &quot;المشروع البحثي&quot;</div>
        <div>وزارة التربية والتعليم والتعليم الفني</div>
      </div>
    `;
  }
  return `
    <div style="text-align:center; font-size:12px; line-height:1.6; color:${INK_DARK}; font-weight:700; margin-bottom:6px;">
      <div>Egyptian Baccalaureate System — Grade 11 (First Cohort)</div>
      <div>Applied Activity: &quot;Research Project&quot;</div>
      <div>Ministry of Education and Technical Education</div>
    </div>
  `;
}

function buildTeamworkReasons(item: ResearchOrderItem, isAr: boolean): string[] {
  const s = item.subjectLabel;
  const t = sanitizeAcademicText(item.researchTitle, false);
  if (isAr) {
    return [
      `لأن موضوع «${t}» قريب من حياتنا اليومية ونناقشه داخل المدرسة.`,
      `ارتباطه المباشر بدروس مادة (${s}) بالصف الثاني بكالوريا لتطبيق الفهم العملي.`,
      `وجود تساؤلات حوله تحتاج بحثاً منظماً خارج الاكتفاء بملخصات الكتاب.`,
      `توافر مصادر موثوقة مثل بنك المعرفة المصري ومكتبة الإسكندرية.`,
      `رغبتنا في تقسيم البحث إلى أسئلة فرعية متكاملة يخرج منها عمل منظم.`,
    ];
  }
  return [
    `The topic "${t}" is closely related to our daily life and classroom discussions.`,
    `It directly connects to our Grade 11 (${s}) curriculum for practical application.`,
    `It raises meaningful questions that require structured research beyond textbook summaries.`,
    `Reliable academic sources are available, such as the Egyptian Knowledge Bank (EKB) and Bibliotheca Alexandrina.`,
    `It allows our team to divide the work into integrated sub-questions for an organized project.`,
  ];
}

function buildCurriculumLinks(item: ResearchOrderItem, isAr: boolean): string[] {
  const s = item.subjectLabel;
  if (isAr) {
    return [
      `يرتبط بوحدات مقرر مادة (${s}) ويربط المفاهيم الدراسية بأمثلة واقعية.`,
      `ينمّي مهارة صياغة الأسئلة البحثية وجمع الأدلة والمقارنة الموضوعية.`,
      `يدرّب الطلاب على توثيق المراجع الرسمية والتمييز بين المعلومة الدقيقة والرأي.`,
      `يطوّر مهارات العمل الجماعي وإعداد استبيان ميداني وقراءة نتائجه بالأرقام.`,
      `يعزز القدرة على كتابة تقرير منظم وعرضه أمام المعلم وزملاء الفصل.`,
    ];
  }
  return [
    `Links directly to (${s}) curriculum units and connects academic concepts to real-life examples.`,
    `Develops skills in formulating research questions, gathering evidence, and objective comparison.`,
    `Trains students to document official sources and distinguish verified facts from opinions.`,
    `Builds teamwork skills, field survey design, and quantitative data interpretation.`,
    `Strengthens the ability to write a structured report and present it clearly to teachers and peers.`,
  ];
}

function buildIndividualStage1Content(item: ResearchOrderItem, memberIndex: number, isAr: boolean) {
  const s = item.subjectLabel;
  if (isAr) {
    const sets = [
      {
        tools: 'استبيان ميداني للطلاب، وتحليل مراجع علمية من بنك المعرفة المصري.',
        reason: 'الاستبيان يوضح آراء زملائنا الفعلية، والمراجع تضبط دقة المعلومات.',
        sample: '40 طالباً وطالبة بالصف الثاني الثانوي بالمدرسة (الفصل الحالي).',
        sources: `كتاب الوزارة (${s})، بنك المعرفة المصري، مكتبة الإسكندرية، مقالات محكمة.`,
        challenges: 'ضيق الوقت بين المذاكرة والبحث، واختيار مصادر حديثة وموثوقة.',
      },
      {
        tools: 'تحليل بيانات وإحصاءات رسمية، ومقارنة بين نماذج وكتب أكاديمية.',
        reason: 'المقارنة بين المصادر وربطها بأرقام رسمية تجعل الإجابة أوضح وأدق.',
        sample: 'بيانات آخر 5 سنوات مع استطلاع آراء طلاب الصف الثاني الثانوي.',
        sources: `كتاب الوزارة (${s})، بنك المعرفة المصري، تقارير رسمية، لقاء معلم المادة.`,
        challenges: 'اختلاف بعض الأرقام بين المصادر والحاجة لتبسيط بعض المصطلحات.',
      },
      {
        tools: 'ملاحظة منظمة ومقابلة قصيرة مع معلم المادة، بجانب استبيان الطلاب.',
        reason: 'الجمع بين رأي المعلم وتجربة الطلاب يعطي صورة واقعية متوازنة.',
        sample: 'مقابلتان تعليميتان بالمدرسة وعينة من 40 طالباً في الاستبيان.',
        sources: `كتاب الوزارة (${s})، مكتبة المدرسة، بنك المعرفة المصري، دوريات رسمية.`,
        challenges: 'تنظيم وقت المقابلة مع المعلم ومراجعة الصياغة لتكون واضحة.',
      },
      {
        tools: 'تحليل وثائق ومراجع إلكترونية معتمدة، والاستبيان الميداني.',
        reason: 'لربط الجانب النظري في المقرر بأمثلة تطبيقية سهلة الفهم.',
        sample: 'تطبيقات مختارة مرتبطة بالبيئة المدرسية والمصرية.',
        sources: `كتاب (${s})، بنك المعرفة المصري، مكتبة الإسكندرية، كتب أكاديمية.`,
        challenges: 'التأكد من صحة المعلومات الإلكترونية وتجنب المواقع غير الرسمية.',
      },
      {
        tools: 'دراسة حالة تطبيقية، وتحليل جداول مقارنة، وتلخيص الاستبيان.',
        reason: 'دراسة الحالة توضح النتائج عملياً وتدعم توصيات الفريق النهائية.',
        sample: 'نموذج تطبيقي واضح مع الاستفادة من نتائج استبيان 40 طالباً.',
        sources: `كتاب (${s})، بنك المعرفة المصري، مواقع رسمية معتمدة، مراجع جامعية.`,
        challenges: 'التركيز على أهم النقاط دون إطالة وربطها بخاتمة البحث.',
      },
    ];
    return sets[memberIndex % sets.length];
  }

  const enSets = [
    {
      tools: 'Student field survey and analysis of peer-reviewed references from the Egyptian Knowledge Bank (EKB).',
      reason: 'The survey reflects real student perspectives, while academic references ensure accuracy.',
      sample: '40 Grade 11 Baccalaureate students from the current school cohort.',
      sources: `Ministry of Education (${s}) textbook, EKB, Bibliotheca Alexandrina, peer-reviewed articles.`,
      challenges: 'Balancing study time with research tasks and selecting recent, reliable sources.',
    },
    {
      tools: 'Analysis of official statistics and comparison between academic books and case models.',
      reason: 'Comparing multiple sources with verified figures makes the findings clearer and more accurate.',
      sample: 'Data from the past 5 years combined with Grade 11 student survey responses.',
      sources: `Ministry of Education (${s}) textbook, EKB, official reports, teacher consultation.`,
      challenges: 'Reconciling minor differences between sources and simplifying technical terminology.',
    },
    {
      tools: 'Structured observation, a short interview with the subject teacher, and student survey data.',
      reason: 'Combining teacher expertise with student experience gives a balanced, realistic view.',
      sample: 'Two school-based educational interviews and a sample of 40 surveyed students.',
      sources: `Ministry of Education (${s}) textbook, school library, EKB, official journals.`,
      challenges: 'Scheduling the teacher interview and ensuring clear, unbiased wording.',
    },
    {
      tools: 'Document analysis of accredited digital references alongside the field survey.',
      reason: 'Connects theoretical curriculum concepts to clear, practical real-world examples.',
      sample: 'Selected practical applications linked to the Egyptian school environment.',
      sources: `(${s}) textbook, EKB, Bibliotheca Alexandrina, academic reference books.`,
      challenges: 'Verifying online information and avoiding unaccredited websites.',
    },
    {
      tools: 'Applied case study, comparative tables, and synthesis of the field survey results.',
      reason: 'The case study demonstrates practical outcomes and supports the team’s final recommendations.',
      sample: 'One focused case model supported by data from 40 surveyed students.',
      sources: `(${s}) textbook, EKB, official institutional portals, university references.`,
      challenges: 'Keeping the analysis concise and tightly linked to the conclusion.',
    },
  ];
  return enSets[memberIndex % enSets.length];
}

function buildTeamworkFormHtml(
  order: ResearchOrder,
  item: ResearchOrderItem,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const align = isAr ? 'right' : 'left';
  const font = getFontStack(item.language);
  const memberSlots = [0, 1, 2, 3, 4];
  const reasons = buildTeamworkReasons(item, isAr);
  const links = buildCurriculumLinks(item, isAr);
  const itemDir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const cleanGroupName = (order.groupName || '').trim();
  const cleanTeacherName = (order.teacherName || '').trim();
  const marginSide = isAr ? 'margin-right' : 'margin-left';

  const renderRuledList = (rows: string[]) =>
    rows
      .map(
        (txt, i) => `
      <tr>
        <td style="border:1px solid #d9b8a9; padding:2px 8px; line-height:1.45; text-align:${align}; vertical-align:middle;">
          <strong style="font-size:10.5px; color:${INK_DARK}; ${isAr ? 'margin-left' : 'margin-right'}:5px;">${i + 1}.</strong>${handSpan(txt, dir, 'sm')}
        </td>
      </tr>`
      )
      .join('');

  const subQuestionRows = memberSlots
    .map((idx) => {
      const m = order.members[idx];
      return `
        <tr>
          <td style="border:1px solid ${BORDER_DARK}; padding:3px 7px; height:28px; width:34%; text-align:${align}; vertical-align:middle; word-break:break-word;">
            <strong style="font-size:10.5px;">${idx + 1}.</strong> ${m ? handSpan(m.name, /[\u0600-\u06FF]/.test(m.name) ? 'rtl' : 'ltr', 'md', true) : ''}
          </td>
          <td style="border:1px solid ${BORDER_DARK}; padding:3px 7px; height:28px; width:66%; text-align:${align}; vertical-align:middle; word-break:break-word;" dir="${itemDir}">
            ${m ? handSpan(m.subQuestion || '', itemDir, 'sm') : ''}
          </td>
        </tr>`;
    })
    .join('');

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:22px 42px 18px 42px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap">
        ${renderOfficialFormHeader(isAr)}

        <div style="width:70%; margin:3px auto 9px auto; text-align:center; background:#f4c7b0; border:1px solid #c98669; border-radius:4px; padding:4px 12px; font-size:12px; font-weight:700; color:#111827;">
          ${isAr ? 'يتم إدخال بيانات هذا الجزء بشكل جماعي' : 'This section is completed collectively by the team'}
        </div>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin-bottom:3px; text-align:${align};">
          ${isAr ? 'بيانات المشروع والفريق' : 'Project & Team Information'}
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:5px; color:${INK_DARK};">
          <tr>
            <td style="width:36%; padding:2px ${isAr ? '0' : '8px'} 3px ${isAr ? '8px' : '0'}; vertical-align:top;">
              <strong>${isAr ? 'المادة الدراسية:' : 'Subject:'}</strong>
              <span style="${marginSide}:4px;">${handSpan(item.subjectLabel, itemDir, 'lg')}</span>
            </td>
            <td style="width:64%; padding:2px 0 3px 0; vertical-align:top;">
              <strong>${isAr ? 'عنوان المشروع:' : 'Project Title:'}</strong>
              <span style="${marginSide}:4px;">${handSpan(item.researchTitle, itemDir, item.researchTitle.length > 75 ? 'sm' : 'md')}</span>
            </td>
          </tr>
          <tr>
            <td colspan="2" style="padding:2px 0 4px 0; vertical-align:top;">
              <strong>${isAr ? 'السؤال البحثي الرئيسي:' : 'Main Research Question:'}</strong>
              <span style="${marginSide}:4px;">${handSpan(item.mainQuestion, itemDir, item.mainQuestion.length > 90 ? 'sm' : 'md')}</span>
            </td>
          </tr>
        </table>

        <div style="font-size:10.5px; font-weight:700; color:${INK_DARK}; margin-bottom:3px; text-align:${align};">
          ${isAr ? 'سبب اختيار المجموعة للسؤال:' : 'Why the team chose this research question:'}
        </div>
        <table style="width:100%; margin:0 auto 6px auto; border-collapse:collapse; border:1px solid #d9b8a9; page-break-inside:avoid;">
          <tbody>${renderRuledList(reasons)}</tbody>
        </table>

        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:6px; color:${INK_DARK};">
          <tr>
            <td style="width:38%; padding:2px ${isAr ? '0' : '8px'} 3px ${isAr ? '8px' : '0'};">
              <strong>${isAr ? 'عدد أعضاء الفريق:' : 'Team Size:'}</strong>
              <span style="${marginSide}:4px;">${handSpan(isAr ? `${order.members.length} طلاب` : `${order.members.length} Students`, dir, 'lg')}</span>
            </td>
            <td style="width:62%; padding:2px 0 3px 0;">
              <strong>${isAr ? 'اسم المعلم/المشرف:' : 'Teacher / Supervisor:'}</strong>
              <span style="${marginSide}:4px;">${cleanTeacherName ? handSpan(cleanTeacherName, /[\u0600-\u06FF]/.test(cleanTeacherName) ? 'rtl' : 'ltr', 'lg', true) : ''}</span>
            </td>
          </tr>
          <tr>
            <td colspan="2" style="padding:2px 0 3px 0;">
              <strong>${isAr ? 'المدرسة والإدارة التعليمية:' : 'School & Educational District:'}</strong>
              <span style="${marginSide}:4px;">${handSpan(`${order.schoolName} — ${order.educationalAdmin}`, /[\u0600-\u06FF]/.test(order.schoolName) ? 'rtl' : 'ltr', 'md', true)}</span>
            </td>
          </tr>
          <tr>
            <td style="width:45%; padding:3px ${isAr ? '0' : '8px'} 4px ${isAr ? '8px' : '0'};">
              <strong>${isAr ? 'تاريخ بدء المشروع:' : 'Project Start Date:'}</strong>
              <span style="${marginSide}:8px;">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
            </td>
            <td style="width:55%; padding:3px 0 4px 0;">
              <strong>${isAr ? 'الموعد النهائي للتسليم:' : 'Submission Deadline:'}</strong>
              <span style="${marginSide}:8px;">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
            </td>
          </tr>
        </table>

        <div style="font-size:10.5px; font-weight:700; color:${INK_DARK}; margin-bottom:3px; text-align:${align};">
          ${isAr ? 'ربط المشروع بالمناهج الدراسية:' : 'Curriculum Links:'}
        </div>
        <table style="width:100%; margin:0 auto 6px auto; border-collapse:collapse; border:1px solid #d9b8a9; page-break-inside:avoid;">
          <tbody>${renderRuledList(links)}</tbody>
        </table>

        <div style="font-size:10.5px; font-weight:700; color:${INK_DARK}; margin-bottom:3px; text-align:${align};">
          ${isAr ? 'أسماء أعضاء الفريق وتوزيع الأسئلة الفرعية:' : 'Team Members & Sub-Questions Distribution:'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10px; margin-bottom:6px; page-break-inside:avoid;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG};">
              <th style="border:1px solid ${BORDER_DARK}; padding:4px 6px; width:34%; text-align:${align};">${isAr ? 'اسم الطالب' : 'Student Name'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:4px 6px; width:66%; text-align:${align};">${isAr ? 'السؤال الفرعي' : 'Assigned Sub-Question'}</th>
            </tr>
          </thead>
          <tbody>${subQuestionRows}</tbody>
        </table>

        <div style="width:100%; margin:6px auto 0 auto; border:1px solid #b9a99a; border-radius:4px; padding:7px 18px; text-align:center; background:#ffffff;">
          <span style="font-size:11.5px; font-weight:700; color:#9a5b32;">${isAr ? 'والآن.... اختاروا اسم مجموعتكم!' : 'Now... Choose Your Team Name!'}</span>
          <span style="display:inline-block; min-width:210px; border-bottom:1px dotted #b9a99a; ${marginSide}:12px; min-height:22px; vertical-align:middle;">
            ${cleanGroupName ? handSpan(cleanGroupName, /[\u0600-\u06FF]/.test(cleanGroupName) ? 'rtl' : 'ltr', 'lg', true) : '&nbsp;'}
          </span>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? 'استمارة العمل الجماعي — وزارة التربية والتعليم والتعليم الفني' : 'Teamwork Form — Ministry of Education and Technical Education'}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

function buildIndividualFormHtml(
  order: ResearchOrder,
  item: ResearchOrderItem,
  memberIndex: number,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const align = isAr ? 'right' : 'left';
  const marginSide = isAr ? 'margin-right' : 'margin-left';
  const member = order.members[memberIndex];
  const font = getFontStack(item.language);
  const itemDir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const stage1 = buildIndividualStage1Content(item, memberIndex, isAr);
  const cleanGroupName = (order.groupName || '').trim();

  const timelineRows = isAr
    ? [
        { stage: '1.التهيئة وإعداد الخطة', tasks: 'تحديد العنوان والسؤال والأهداف والمنهجية والموارد', status: 'تم التنفيذ بنجاح' },
        { stage: '2.جمع المادة العلمية', tasks: 'جمع المصادر وتصنيف المعلومات وتوثيقها وإعداد المسودة', status: 'تم التنفيذ' },
        { stage: '3.التغذية الراجعة والتطبيق الميداني', tasks: 'مراجعة المسودة، تعديلها وتجريب الأدوات وتطبيقها عند الحاجة', status: 'تم التطبيق والمراجعة' },
        { stage: '4.التحليل والنتائج والتوصيات', tasks: 'تنظيم البيانات وتحليلها ومناقشة النتائج واستخراج التوصيات', status: 'تم التحليل والنتائج' },
        { stage: '5.المنتج النهائي للبحث', tasks: 'إعداد التقرير النهائي ومراجعته وتوثيق مصادره', status: 'تم الإعداد' },
        { stage: '6.العرض التقديمي', tasks: 'إعداد الشرائح وتوزيع الأدوار والتدرب على العرض', status: 'جاهز للعرض' },
      ]
    : [
        { stage: '1. Preparation & Planning', tasks: 'Define title, research question, objectives, methodology, and resources', status: 'Completed' },
        { stage: '2. Data & Literature Gathering', tasks: 'Collect sources, classify information, cite references, and draft', status: 'Completed' },
        { stage: '3. Feedback & Field Application', tasks: 'Review and revise draft; pilot and apply research tools as needed', status: 'Applied & Reviewed' },
        { stage: '4. Analysis, Findings & Recommendations', tasks: 'Organize and analyze data, discuss findings, and extract recommendations', status: 'Analyzed' },
        { stage: '5. Final Research Product', tasks: 'Prepare, proofread, and finalize the complete report and references', status: 'Prepared' },
        { stage: '6. Oral Presentation', tasks: 'Design slides, assign speaking roles, and rehearse delivery', status: 'Ready' },
      ];

  return `
    <div dir="${dir}" style="position:relative; width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:26px 42px 20px 42px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div style="position:absolute; ${isAr ? 'right:0; border-right:none;' : 'left:0; border-left:none;'} top:510px; width:34px; height:36px; background:#f8fafc; border:1px solid ${BORDER_LIGHT}; display:flex; align-items:center; justify-content:center; font-size:14px; font-weight:600; color:${BORDER_DARK};">
        2
      </div>

      <div class="pdf-body-wrap">
        ${renderOfficialFormHeader(isAr)}

        <div style="width:58%; margin:4px auto 10px auto; text-align:center; background:#b8dcf5; border:1px solid #5c98c6; border-radius:4px; padding:5px 12px; font-size:12.5px; font-weight:700; color:#111827;">
          ${isAr ? 'يتم كتابة هذا الجزء بشكل فردي' : 'This section is completed individually'}
        </div>

        <div style="font-size:11px; line-height:1.9; color:${INK_DARK}; margin-bottom:6px; text-align:${align};">
          <div>
            <strong>${isAr ? 'اسم الطالب:' : 'Student Name:'}</strong>
            <span style="${marginSide}:8px;">${handSpan(member.name, /[\u0600-\u06FF]/.test(member.name) ? 'rtl' : 'ltr', 'lg', true)}</span>
          </div>
          <div>
            <strong>${isAr ? 'اسم المجموعة البحثية:' : 'Research Team Name:'}</strong>
            <span style="${marginSide}:8px;">${cleanGroupName ? handSpan(cleanGroupName, /[\u0600-\u06FF]/.test(cleanGroupName) ? 'rtl' : 'ltr', 'lg', true) : ''}</span>
          </div>
          <div>
            <strong>${isAr ? 'السؤال البحثي الرئيسي:' : 'Main Research Question:'}</strong>
            <span style="${marginSide}:8px;">${handSpan(item.mainQuestion, itemDir, item.mainQuestion.length > 90 ? 'sm' : 'md')}</span>
          </div>
        </div>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0; text-align:${align};">
          ${isAr ? 'المرحلة الأولى: التهيئة واختيار خطة المشروع وإعداد خطة العمل:' : 'Stage 1: Preparation, Project Plan Selection & Action Plan:'}
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:10.5px; line-height:1.45; color:${INK_DARK}; margin-bottom:10px; table-layout:fixed; page-break-inside:avoid;">
          <tbody>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; width:24%; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'السؤال الفرعي المسؤول عنه' : 'Assigned Sub-Question'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; width:76%; vertical-align:middle; text-align:${align};" dir="${itemDir}">
                ${handSpan(member.subQuestion || '', itemDir, 'md')}
              </td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'الأدوات التي أرغب في استخدامها في المشروع' : 'Research Tools I Plan to Use'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; vertical-align:middle; text-align:${align};">
                ${handSpan(stage1.tools, dir, 'md')}
              </td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'مبررات اختيار الأدوات :' : 'Justification for Tool Selection:'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; vertical-align:middle; text-align:${align};">
                ${handSpan(stage1.reason, dir, 'md')}
              </td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'العينة أو الفترة الزمنية' : 'Sample or Time Frame'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; vertical-align:middle; text-align:${align};">
                ${handSpan(stage1.sample, dir, 'md')}
              </td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'المصادر الأولية المقترحة' : 'Proposed Primary Sources'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; vertical-align:middle; text-align:${align};">
                ${handSpan(stage1.sources, dir, 'md')}
              </td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px; font-weight:700; text-align:center; vertical-align:middle;">
                ${isAr ? 'التحديات المحتملة:' : 'Potential Challenges:'}
              </td>
              <td style="border:1px solid ${BORDER_DARK}; padding:6px 9px; vertical-align:middle; text-align:${align};">
                ${handSpan(stage1.challenges, dir, 'md')}
              </td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 2px 0; text-align:${align};">
          ${isAr ? 'الخريطة الزمنية للمشروع' : 'Project Timeline'}
        </div>
        <div style="font-size:10px; color:${INK_BODY}; margin-bottom:6px; text-align:${align};">
          ${isAr ? 'تُحدث الخريطة عند الحاجة، مع تسجيل تاريخ التسليم الفعلي وما تم إنجازه' : 'Update this timeline as needed, recording actual submission dates and progress.'}
        </div>

        <table style="width:100%; margin:0 auto; border-collapse:collapse; font-size:10px; line-height:1.4; color:${INK_DARK}; table-layout:fixed; page-break-inside:avoid;">
          <thead>
            <tr style="background:#1b4f7a; color:#ffffff;">
              <th style="border:1px solid #153e63; padding:6px 5px; width:23%; text-align:center; font-weight:700;">${isAr ? 'المرحلة' : 'Stage'}</th>
              <th style="border:1px solid #153e63; padding:6px 5px; width:33%; text-align:center; font-weight:700;">${isAr ? 'المهام والأنشطة' : 'Tasks & Activities'}</th>
              <th style="border:1px solid #153e63; padding:6px 5px; width:22%; text-align:center; font-weight:700;">${isAr ? 'حالة التنفيذ / ملاحظات' : 'Status / Notes'}</th>
              <th style="border:1px solid #153e63; padding:6px 4px; width:11%; text-align:center; font-weight:700;">${isAr ? 'موعد البدء' : 'Start Date'}</th>
              <th style="border:1px solid #153e63; padding:6px 4px; width:11%; text-align:center; font-weight:700;">${isAr ? 'موعد التسليم' : 'Due Date'}</th>
            </tr>
          </thead>
          <tbody>
            ${timelineRows
              .map(
                (r) => `
              <tr>
                <td style="border:1px solid ${BORDER_DARK}; padding:6px 5px; font-weight:600; text-align:${align}; vertical-align:middle;">
                  ${r.stage}
                </td>
                <td style="border:1px solid ${BORDER_DARK}; padding:6px 5px; text-align:center; vertical-align:middle;">
                  ${r.tasks}
                </td>
                <td style="border:1px solid ${BORDER_DARK}; padding:6px 5px; text-align:center; vertical-align:middle;">
                  ${handSpan(r.status, dir, 'md')}
                </td>
                <td style="border:1px solid ${BORDER_DARK}; padding:6px 4px; text-align:center; vertical-align:middle;">
                  &nbsp;
                </td>
                <td style="border:1px solid ${BORDER_DARK}; padding:6px 4px; text-align:center; vertical-align:middle;">
                  &nbsp;
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? `استمارة العمل الفردي — ${escapeHtml(member.name)}` : `Individual Work Form — ${escapeHtml(member.name)}`}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

function buildTocPageHtml(
  item: ResearchOrderItem,
  order: ResearchOrder,
  tocEntries: Array<{ title: string; subtitle?: string; pageNo: number }>,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const font = getFontStack(item.language);

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:46px 52px 28px 52px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div>
        <div style="border-bottom:2px solid ${INK_DARK}; padding-bottom:10px; margin-bottom:22px; display:flex; justify-content:space-between; align-items:flex-end;">
          <div style="font-size:22px; font-weight:700; color:${INK_DARK};">
            ${isAr ? 'فهرس المحتويات' : 'Table of Contents'}
          </div>
          <div style="font-size:10.5px; color:${INK_MUTED};">
            ${escapeHtml(item.subjectLabel)} — ${escapeHtml(order.schoolName)}
          </div>
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:12px; page-break-inside:avoid;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG}; color:${INK_DARK};">
              <th style="border:1px solid ${BORDER_LIGHT}; padding:8px 6px; width:38px; text-align:center;">${isAr ? 'م' : '#'}</th>
              <th style="border:1px solid ${BORDER_LIGHT}; padding:8px 10px; text-align:${isAr ? 'right' : 'left'};">${isAr ? 'القسم / المبحث' : 'Section / Chapter'}</th>
              <th style="border:1px solid ${BORDER_LIGHT}; padding:8px 6px; width:64px; text-align:center;">${isAr ? 'الصفحة' : 'Page'}</th>
            </tr>
          </thead>
          <tbody>
            ${tocEntries
              .map(
                (entry, idx) => `
              <tr>
                <td style="border:1px solid ${BORDER_LIGHT}; padding:8px 6px; text-align:center; font-weight:600; color:${INK_DARK}; vertical-align:top;">${idx + 1}</td>
                <td style="border:1px solid ${BORDER_LIGHT}; padding:8px 10px; color:${INK_DARK}; vertical-align:top;">
                  <div style="font-weight:600;">${escapeHtml(entry.title)}</div>
                  ${entry.subtitle ? `<div style="font-size:10.5px; color:${INK_MUTED}; font-weight:400; margin-top:2px;">${escapeHtml(entry.subtitle)}</div>` : ''}
                </td>
                <td style="border:1px solid ${BORDER_LIGHT}; padding:8px 6px; text-align:center; font-weight:700; color:${INK_DARK}; vertical-align:top;">${entry.pageNo}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:6px;">
        <span>${escapeHtml(sanitizeAcademicText(item.researchTitle, false))}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

const MIN_TOTAL_PAGES = 20;
const MAX_TOTAL_PAGES = 30;
const IDEAL_MIN_TOTAL = 23;
const IDEAL_MAX_TOTAL = 27;
const IDEAL_TARGET_TOTAL = 25;

interface BodyStyleProfile {
  t: number;
  padTop: number;
  padSide: number;
  padBottom: number;
  contentWidthPx: number;
  maxBodyHeightPx: number;
  headerBottomGap: number;
  secTitleSize: number;
  secMetaSize: number;
  secSubSize: number;
  secTopMargin: number;
  secBottomMargin: number;
  h2Size: number;
  h2Top: number;
  h2Bottom: number;
  h3Size: number;
  h3Top: number;
  h3Bottom: number;
  pSize: number;
  pLine: number;
  pGap: number;
  liSize: number;
  liLine: number;
  liGap: number;
  tableSize: number;
  tableLine: number;
  tablePadY: number;
  tablePadX: number;
  tableGap: number;
  runningHeaderH: number;
  runningFooterH: number;
}

function lerp(min: number, max: number, t: number): number {
  return min + (max - min) * t;
}

function buildBodyProfile(rawT: number): BodyStyleProfile {
  const t = Math.max(0, Math.min(1, rawT));
  const padTop = Math.round(lerp(28, 46, t));
  const padSide = Math.round(lerp(42, 58, t));
  const padBottom = Math.round(lerp(24, 38, t));
  const headerBottomGap = Math.round(lerp(9, 17, t));
  const runningHeaderH = 18 + headerBottomGap;
  const runningFooterH = 24;
  const pSize = Number(lerp(11.6, 15.4, t).toFixed(2));
  const pLine = Number(lerp(1.56, 1.98, t).toFixed(2));

  return {
    t,
    padTop,
    padSide,
    padBottom,
    contentWidthPx: A4_WIDTH_PX - padSide * 2,
    maxBodyHeightPx: A4_HEIGHT_PX - padTop - padBottom - runningHeaderH - runningFooterH - 8,
    headerBottomGap,
    secTitleSize: Number((pSize + lerp(4.0, 5.2, t)).toFixed(2)),
    secMetaSize: Number((pSize - 0.8).toFixed(2)),
    secSubSize: Number((pSize - 1.3).toFixed(2)),
    secTopMargin: Math.round(lerp(14, 28, t)),
    secBottomMargin: Math.round(lerp(8, 15, t)),
    h2Size: Number((pSize + lerp(2.6, 3.6, t)).toFixed(2)),
    h2Top: Math.round(lerp(11, 22, t)),
    h2Bottom: Math.round(lerp(5, 10, t)),
    h3Size: Number((pSize + lerp(1.3, 2.0, t)).toFixed(2)),
    h3Top: Math.round(lerp(9, 17, t)),
    h3Bottom: Math.round(lerp(4, 8, t)),
    pSize,
    pLine,
    pGap: Math.round(lerp(6, 14, t)),
    liSize: Number((pSize - 0.25).toFixed(2)),
    liLine: Number((pLine - 0.06).toFixed(2)),
    liGap: Math.round(lerp(4, 9, t)),
    tableSize: Number(lerp(10.0, 12.8, t).toFixed(2)),
    tableLine: Number(lerp(1.38, 1.72, t).toFixed(2)),
    tablePadY: Math.round(lerp(5, 10, t)),
    tablePadX: Math.round(lerp(6, 10, t)),
    tableGap: Math.round(lerp(7, 14, t)),
    runningHeaderH,
    runningFooterH,
  };
}

function buildCleanSectionHeaderHtml(
  title: string,
  isAr: boolean,
  isTopOfPage: boolean,
  profile: BodyStyleProfile,
  meta?: { studentName?: string; subQuestion?: string }
): string {
  const cleanTitle = sanitizeAcademicText(title, false);
  const preparedLabel = meta?.studentName ? getPreparedByLabel(meta.studentName, isAr) : '';
  const topMargin = isTopOfPage ? '0' : `${profile.secTopMargin}px`;
  return `
    <div style="page-break-after:avoid; break-after:avoid; border-bottom:1.5px solid ${INK_DARK}; padding-bottom:6px; margin:${topMargin} 0 ${profile.secBottomMargin}px 0;">
      <div style="font-size:${profile.secTitleSize}px; font-weight:700; color:${INK_DARK}; line-height:1.42;">${escapeHtml(cleanTitle)}</div>
      ${meta?.studentName ? `<div style="font-size:${profile.secMetaSize}px; color:${INK_BODY}; font-weight:600; margin-top:3px;">${preparedLabel} ${escapeHtml(meta.studentName)}</div>` : ''}
      ${meta?.subQuestion ? `<div style="font-size:${profile.secSubSize}px; color:${INK_MUTED}; margin-top:2px; line-height:1.45;"><strong>${isAr ? 'السؤال الفرعي:' : 'Sub-question:'}</strong> ${escapeHtml(sanitizeAcademicText(meta.subQuestion, false))}</div>` : ''}
    </div>
  `;
}

type FlowAtom =
  | {
      kind: 'section_header';
      sectionId: string;
      tocTitle: string;
      tocSubtitle?: string;
      title: string;
      meta?: { studentName?: string; subQuestion?: string };
      keepWithNext: true;
    }
  | {
      kind: 'h2' | 'h3';
      text: string;
      keepWithNext: true;
    }
  | {
      kind: 'p' | 'li';
      text: string;
      keepWithNext: false;
    }
  | {
      kind: 'table';
      tableId: string;
      rows: string[][];
      keepWithNext: false;
    };

interface MeasuredPiece {
  html: string;
  height: number;
  kind: 'section_header' | 'h2' | 'h3' | 'p' | 'li' | 'table_row';
  sectionId?: string;
  tocTitle?: string;
  tocSubtitle?: string;
  isTopHtml?: string;
  keepWithNext: boolean;
  tableMeta?: {
    tableId: string;
    theadHtml: string;
    theadHeight: number;
    colGroupHtml: string;
    rowHtml: string;
    rowIndex: number;
    isLastRow: boolean;
  };
}
function buildAtomHtml(
  atom: FlowAtom,
  isAr: boolean,
  align: 'right' | 'left',
  profile: BodyStyleProfile,
  isTopOfPage = false
): string {
  if (atom.kind === 'section_header') {
    return buildCleanSectionHeaderHtml(atom.title, isAr, isTopOfPage, profile, atom.meta);
  }
  if (atom.kind === 'h2') {
    const mt = isTopOfPage ? '0' : `${profile.h2Top}px`;
    return `<h2 style="page-break-after:avoid; break-after:avoid; font-size:${profile.h2Size}px; font-weight:700; color:${INK_DARK}; border-bottom:1px solid ${BORDER_LIGHT}; padding-bottom:4px; margin:${mt} 0 ${profile.h2Bottom}px 0; line-height:1.42;">${escapeHtml(atom.text)}</h2>`;
  }
  if (atom.kind === 'h3') {
    const mt = isTopOfPage ? '0' : `${profile.h3Top}px`;
    return `<h3 style="page-break-after:avoid; break-after:avoid; font-size:${profile.h3Size}px; font-weight:700; color:${INK_DARK}; margin:${mt} 0 ${profile.h3Bottom}px 0; line-height:1.4;">${escapeHtml(atom.text)}</h3>`;
  }
  if (atom.kind === 'li') {
    return `<div style="page-break-inside:avoid; break-inside:avoid; display:flex; align-items:flex-start; gap:7px; margin:0 0 ${profile.liGap}px 0; font-size:${profile.liSize}px; line-height:${profile.liLine}; color:${INK_BODY}; text-align:justify;">
      <span style="color:${INK_DARK}; font-weight:700; flex-shrink:0;">•</span>
      <span>${formatInlineMarkdown(atom.text)}</span>
    </div>`;
  }
  if (atom.kind === 'p') {
    return `<p style="page-break-inside:avoid; break-inside:avoid; font-size:${profile.pSize}px; line-height:${profile.pLine}; color:${INK_BODY}; margin:0 0 ${profile.pGap}px 0; text-align:justify;">${formatInlineMarkdown(atom.text)}</p>`;
  }
  if (atom.kind !== 'table') return '';
  const header = atom.rows[0] || [];
  const bodyRows = atom.rows.slice(1);
  return `
    <table data-measure-table="${atom.tableId}" style="width:100%; border-collapse:collapse; margin:${profile.tableGap}px 0; font-size:${profile.tableSize}px; line-height:${profile.tableLine};">
      <thead>
        <tr style="page-break-inside:avoid; break-inside:avoid; background:${TABLE_HEADER_BG}; color:${INK_DARK};">
          ${header.map((c) => `<th style="border:1px solid ${BORDER_DARK}; padding:${profile.tablePadY}px ${profile.tablePadX}px; text-align:${align}; font-weight:700;">${formatInlineMarkdown(c)}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${bodyRows
          .map(
            (row, rIdx) => `
          <tr style="page-break-inside:avoid; break-inside:avoid; background:${rIdx % 2 === 0 ? '#ffffff' : '#fafbfc'};">
            ${row.map((c) => `<td style="border:1px solid ${BORDER_LIGHT}; padding:${profile.tablePadY}px ${profile.tablePadX}px; color:${INK_BODY}; vertical-align:top; text-align:${align}; word-break:break-word;">${formatInlineMarkdown(c)}</td>`).join('')}
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function buildSubjectFlowAtoms(
  order: ResearchOrder,
  item: ResearchOrderItem,
  subjSections: ResearchSection[]
): FlowAtom[] {
  const isAr = item.language === 'ar';
  const scopedMembers = getMembersForOrderItem(order.members, item);
  const memberCount = scopedMembers.length;
  const atoms: FlowAtom[] = [];
  let tableSeq = 0;

  for (const sec of subjSections) {
    const cleanTitle = sanitizeAcademicText(sec.title, false);
    const isMabhath = sec.sectionIndex >= 1 && sec.sectionIndex <= memberCount;
    const isFieldStudy = sec.sectionIndex === memberCount + 1;
    const sectionId = `sec_${sec.sectionIndex}`;

    let subtitle: string | undefined;
    let meta: { studentName?: string; subQuestion?: string } | undefined;

    if (isMabhath) {
      const mIdx = sec.sectionIndex - 1;
      const member = scopedMembers[mIdx];
      if (member) {
        const preparedLabel = getPreparedByLabel(member.name, isAr);
        subtitle = `${preparedLabel} ${member.name}`;
        meta = { studentName: member.name, subQuestion: member.subQuestion };
      }
    } else if (isFieldStudy) {
      subtitle = isAr
        ? 'استمارة الاستبيان (11 عبارة وسؤالان مفتوحان) وتحليل النتائج'
        : 'Survey Form (11 Statements & 2 Open-Ended Questions) and Results Analysis';
    }

    atoms.push({
      kind: 'section_header',
      sectionId,
      tocTitle: cleanTitle,
      tocSubtitle: subtitle,
      title: cleanTitle,
      meta,
      keepWithNext: true,
    });

    const blocks = parseMarkdownToBlocks(sec.content);
    for (const b of blocks) {
      if (b.type === 'page_break') continue;
      if (b.type === 'h2') {
        atoms.push({ kind: 'h2', text: b.text || '', keepWithNext: true });
      } else if (b.type === 'h3') {
        atoms.push({ kind: 'h3', text: b.text || '', keepWithNext: true });
      } else if (b.type === 'li') {
        atoms.push({ kind: 'li', text: b.text || '', keepWithNext: false });
      } else if (b.type === 'table' && b.rows && b.rows.length > 0) {
        tableSeq++;
        atoms.push({ kind: 'table', tableId: `tbl_${sec.sectionIndex}_${tableSeq}`, rows: b.rows, keepWithNext: false });
      } else if (b.type === 'p' && (b.text || '').trim()) {
        atoms.push({ kind: 'p', text: b.text || '', keepWithNext: false });
      }
    }
  }

  return atoms;
}

function renderPackedPageContentHtml(pieces: MeasuredPiece[], profile: BodyStyleProfile): string {
  const out: string[] = [];
  let i = 0;
  while (i < pieces.length) {
    const piece = pieces[i];
    if (piece.kind === 'table_row' && piece.tableMeta) {
      const { tableId, theadHtml, colGroupHtml } = piece.tableMeta;
      const rowsHtml: string[] = [];
      let j = i;
      while (j < pieces.length && pieces[j].kind === 'table_row' && pieces[j].tableMeta?.tableId === tableId) {
        rowsHtml.push(pieces[j].tableMeta!.rowHtml);
        j++;
      }
      const isTop = i === 0;
      const mt = isTop ? '0' : `${profile.tableGap}px`;
      out.push(`
        <table style="width:100%; border-collapse:collapse; table-layout:fixed; margin:${mt} 0 ${profile.tableGap}px 0; font-size:${profile.tableSize}px; line-height:${profile.tableLine};">
          ${colGroupHtml}
          <thead>${theadHtml}</thead>
          <tbody>${rowsHtml.join('')}</tbody>
        </table>
      `);
      i = j;
      continue;
    }
    out.push(i === 0 && piece.isTopHtml ? piece.isTopHtml : piece.html);
    i++;
  }
  return out.join('');
}

function buildContentPageHtml(
  item: ResearchOrderItem,
  bodyHtml: string,
  pageNo: number,
  totalPages: number,
  profile: BodyStyleProfile
): string {
  const isAr = item.language === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const font = getFontStack(item.language);

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:${profile.padTop}px ${profile.padSide}px ${profile.padBottom}px ${profile.padSide}px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap" style="flex:1; min-height:0;">
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:9.5px; color:${INK_MUTED}; border-bottom:1px solid ${BORDER_LIGHT}; padding-bottom:4px; margin-bottom:${profile.headerBottomGap}px;">
          <span>${escapeHtml(item.subjectLabel)}</span>
          <span style="max-width:470px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(sanitizeAcademicText(item.researchTitle, false))}</span>
        </div>
        <div>
          ${bodyHtml}
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:center; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px; flex-shrink:0;">
        <span>${isAr ? 'مشروع بحثي — الصف الثاني بكالوريا' : 'Grade 11 Baccalaureate Research Project'}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// Session 2 Official Forms (1 Teamwork Page + 3 Individual Pages per Student)
// Supports Arabic (Aref Ruqaa Blue Ink) & English (Clean Blue Ink)
// -----------------------------------------------------------------------------
function renderSession2Header(isAr: boolean, subTitle: string): string {
  return `
    <div style="text-align:center; border-bottom:2px solid #1b4f7a; padding-bottom:6px; margin-bottom:10px;">
      <div style="font-size:11.5px; font-weight:700; color:${INK_DARK}; line-height:1.5;">
        <div>${isAr ? 'وزارة التربية والتعليم والتعليم الفني' : 'Ministry of Education and Technical Education'}</div>
        <div>${isAr ? 'البكالوريا المصرية - الصف الثاني | النشاط التطبيقي: المشروع البحثي' : 'Egyptian Baccalaureate — Grade 11 | Applied Activity: Research Project'}</div>
      </div>
      <div style="margin-top:4px; font-size:12.5px; font-weight:700; color:#1b4f7a;">
        ${isAr ? 'استمارة الجلسة الثانية | جمع المادة العلمية وبناء قاعدة الأدلة' : 'Session 2 Form | Literature Gathering & Evidence Base'}
      </div>
      <div style="font-size:10px; color:${INK_MUTED}; margin-top:2px;">${subTitle}</div>
    </div>
  `;
}

function buildSession2TeamworkFormHtml(
  order: ResearchOrder,
  item: ResearchOrderItem,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const align = isAr ? 'right' : 'left';
  const font = getFontStack(item.language);
  const memberCount = order.members.length || 3;
  const totalSources = memberCount * 4;
  const verifiedSources = memberCount * 3;
  const totalEvidence = memberCount * 4;

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:24px 40px 18px 40px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap">
        ${renderSession2Header(isAr, isAr ? 'من خطة واضحة إلى معلومات موثوقة يمكن تحليلها' : 'From a clear plan to reliable, analyzable information')}

        <div style="width:65%; margin:0 auto 10px auto; text-align:center; background:#f4c7b0; border:1px solid #c98669; border-radius:4px; padding:4px 10px; font-size:11.5px; font-weight:700;">
          ${isAr ? 'نشاط جماعي — يُستكمل بواسطة فريق العمل' : 'Group Activity — Completed by the Team'}
        </div>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0;">
          ${isAr ? '1. مناقشة التعديلات بناءً على أسئلة المعلم' : '1. Discussing Adjustments Based on Teacher Feedback'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:10px;">
          <thead>
            <tr style="background:#1b4f7a; color:#ffffff;">
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:28%;">${isAr ? 'العناصر (عناصر الخطة)' : 'Plan Element'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:16%; text-align:center;">${isAr ? 'هل سيتم تعديله؟' : 'Will it be revised?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:56%;">${isAr ? 'التعديل المقترح' : 'Proposed Revision'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px; font-weight:600;">${isAr ? 'السؤال البحثي والأهداف' : 'Research Question & Objectives'}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px; text-align:center;">${handSpan(isAr ? 'نعم ☑ / لا ☐' : 'Yes ☑ / No ☐', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'تدقيق صياغة السؤال الرئيسي وربط الأهداف مباشرةً بنتائج الاستبيان الميداني والمصادر الرسمية.' : 'Refine the main question wording and link objectives directly to survey results and official sources.', dir, 'sm')}</td>
            </tr>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px; font-weight:600;">${isAr ? 'الأدوات والعينة الزمنية' : 'Tools & Time Frame'}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px; text-align:center;">${handSpan(isAr ? 'نعم ☑ / لا ☐' : 'Yes ☑ / No ☐', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'تحديد عينة الاستبيان بوضوح (40 طالباً) وضبط الجدول الزمني لجمع الأدلة قبل الجلسة الثالثة.' : 'Define the survey sample clearly (40 students) and adjust the schedule before Session 3.', dir, 'sm')}</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? '2. مناقشة أهم التحديات التي واجهها كل عضو في الفريق، واقتراح حلول' : '2. Key Team Challenges & Proposed Solutions'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:10px; text-align:center;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG};">
              <th style="border:1px solid ${BORDER_DARK}; padding:6px;">${isAr ? 'عدد المصادر التي تم الرجوع إليها' : 'Sources Consulted'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px;">${isAr ? 'عدد المصادر التي تم التحقق منها' : 'Verified Sources'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px;">${isAr ? 'عدد الأدلة والمعلومات المسجلة' : 'Recorded Evidence'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px;">${isAr ? 'أبرز فجوة معلوماتية' : 'Main Information Gap'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:8px;">${handSpan(`${totalSources}`, dir, 'lg')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:8px;">${handSpan(`${verifiedSources}`, dir, 'lg')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:8px;">${handSpan(`${totalEvidence}`, dir, 'lg')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:8px; text-align:${align};">${handSpan(isAr ? 'الحاجة لأمثلة تطبيقية حديثة من البيئة المدرسية المصرية.' : 'Need for recent practical examples from Egyptian schools.', dir, 'sm')}</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? '3. ملاحظات المجموعة حول المصادر (الاتفاق والاختلاف ومدى كفاية المعلومات)' : '3. Group Notes on Sources (Agreement, Conflicts & Sufficiency)'}
        </div>
        <div style="border:1px solid ${BORDER_DARK}; border-radius:4px; padding:10px 12px; min-height:110px; margin-bottom:10px;">
          ${handSpan(
            isAr
              ? `اتفق أعضاء الفريق على أن مصادر بنك المعرفة المصري وكتاب الوزارة (${item.subjectLabel}) متسقة وتدعم الإطار النظري للبحث بوضوح. تم استبعاد بعض المواقع غير الموثقة لعدم وجود مؤلف أو تاريخ نشر. المعلومات المتوافرة كافية مبدئياً للإجابة عن السؤال الرئيسي مع استكمال نتائج الاستبيان الميداني.`
              : `The team agreed that EKB and the Ministry (${item.subjectLabel}) textbook are consistent and strongly support the theoretical framework. Unaccredited sites lacking author or date were excluded. Collected evidence is broadly sufficient to answer the main question alongside field survey findings.`,
            dir,
            'sm'
          )}
        </div>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? '4. مناقشة ومبادلة الآراء حول أدوات البحث المقترحة' : '4. Discussion on Proposed Research Tools'}
        </div>
        <div style="border:1px solid ${BORDER_DARK}; border-radius:4px; padding:10px 12px; min-height:115px;">
          ${handSpan(
            isAr
              ? 'شرح كل عضو الأداة التي اقترحها (الاستبيان الميداني، المقابلة القصيرة مع معلم المادة، وتحليل الوثائق والمراجع الرسمية). أجمع الفريق على أن الدمج بين الاستبيان والمراجع الرسمية يحقق توازناً بين الواقع العملي والدقة العلمية، مع التزام كل عضو بمراجعة أسئلته قبل التطبيق.'
              : 'Each member explained their proposed tool (field survey, brief teacher interview, and official document analysis). The team agreed that combining the survey with accredited references balances practical insight and academic rigor.',
            dir,
            'sm'
          )}
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? 'الجلسة الثانية — العمل الجماعي — وزارة التربية والتعليم' : 'Session 2 — Teamwork Form — Ministry of Education'}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

function buildSession2IndividualPage1Html(
  order: ResearchOrder,
  item: ResearchOrderItem,
  memberIndex: number,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const align = isAr ? 'right' : 'left';
  const font = getFontStack(item.language);
  const member = order.members[memberIndex];
  const groupName = (order.groupName || '').trim();

  const sources = isAr
    ? [
        { author: `كتاب الوزارة (${item.subjectLabel})`, summary: 'المفاهيم الأساسية والأسئلة المحورية المرتبطة بموضوع البحث.', date: '2025/2026', link: 'بوابة التعليم الإلكتروني', viewed: 'ديسمبر 2026' },
        { author: 'بنك المعرفة المصري (EKB)', summary: 'مقالات علمية محكمة تدعم السؤال الفرعي بالأدلة والإحصاءات.', date: '2024', link: 'https://www.ekb.eg', viewed: 'ديسمبر 2026' },
        { author: 'مكتبة الإسكندرية الرقمية', summary: 'خلفية تاريخية ومراجع أكاديمية موثقة.', date: '2023', link: 'https://www.bibalex.org', viewed: 'ديسمبر 2026' },
        { author: 'الاستبيان الميداني بالمدرسة', summary: 'بيانات آراء طلاب الصف الثاني بكالوريا حول موضوع البحث.', date: '2026', link: 'تطبيق ميداني بالمدرسة', viewed: 'ديسمبر 2026' },
      ]
    : [
        { author: `MoE Textbook (${item.subjectLabel})`, summary: 'Core concepts and curriculum framing for the research topic.', date: '2025/2026', link: 'Ministry e-Learning Portal', viewed: 'Dec 2026' },
        { author: 'Egyptian Knowledge Bank (EKB)', summary: 'Peer-reviewed articles supporting the assigned sub-question.', date: '2024', link: 'https://www.ekb.eg', viewed: 'Dec 2026' },
        { author: 'Bibliotheca Alexandrina', summary: 'Academic background and documented reference materials.', date: '2023', link: 'https://www.bibalex.org', viewed: 'Dec 2026' },
        { author: 'School Field Survey', summary: 'Primary data reflecting Grade 11 student responses.', date: '2026', link: 'School-based survey', viewed: 'Dec 2026' },
      ];

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:22px 38px 18px 38px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap">
        ${renderSession2Header(isAr, isAr ? 'الجزء الثاني: استمارة الطالب الفردية (1 من 3)' : 'Part 2: Individual Student Form (1 of 3)')}

        <div style="width:58%; margin:0 auto 8px auto; text-align:center; background:#b8dcf5; border:1px solid #5c98c6; border-radius:4px; padding:4px 10px; font-size:11.5px; font-weight:700;">
          ${isAr ? 'نشاط فردي — أولاً: بيانات الطالب ومهمته البحثية' : 'Individual Activity — 1. Student & Task Details'}
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:10.5px; margin-bottom:10px;">
          <tr>
            <td style="border:1px solid ${BORDER_DARK}; padding:5px 8px; width:50%;"><strong>${isAr ? 'اسم الطالب:' : 'Student Name:'}</strong> ${handSpan(member.name, /[\u0600-\u06FF]/.test(member.name) ? 'rtl' : 'ltr', 'md', true)}</td>
            <td style="border:1px solid ${BORDER_DARK}; padding:5px 8px; width:50%;"><strong>${isAr ? 'اسم المجموعة:' : 'Team Name:'}</strong> ${groupName ? handSpan(groupName, /[\u0600-\u06FF]/.test(groupName) ? 'rtl' : 'ltr', 'md', true) : ''}</td>
          </tr>
          <tr>
            <td colspan="2" style="border:1px solid ${BORDER_DARK}; padding:5px 8px;"><strong>${isAr ? 'السؤال البحثي الرئيسي:' : 'Main Research Question:'}</strong> ${handSpan(item.mainQuestion, dir, 'sm')}</td>
          </tr>
          <tr>
            <td colspan="2" style="border:1px solid ${BORDER_DARK}; padding:5px 8px;"><strong>${isAr ? 'السؤال الفرعي المسؤول عنه:' : 'Assigned Sub-Question:'}</strong> ${handSpan(member.subQuestion || '', dir, 'sm')}</td>
          </tr>
          <tr>
            <td style="border:1px solid ${BORDER_DARK}; padding:5px 8px;"><strong>${isAr ? 'المحور الذي أعمل عليه:' : 'Assigned Axis:'}</strong> ${handSpan(isAr ? `المبحث ${memberIndex + 1}` : `Section ${memberIndex + 1}`, dir, 'sm')}</td>
            <td style="border:1px solid ${BORDER_DARK}; padding:5px 8px;"><strong>${isAr ? 'تاريخ إعداد الاستمارة:' : 'Date:'}</strong> ${handSpan(isAr ? 'ديسمبر 2026' : 'Dec 2026', dir, 'sm')}</td>
          </tr>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0;">
          ${isAr ? 'ثانياً: سجل المصادر التي رجعت إليها' : '2. Record of Consulted Sources'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:9.5px; margin-bottom:10px; table-layout:fixed;">
          <thead>
            <tr style="background:#1b4f7a; color:#ffffff;">
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:5%;">#</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:21%;">${isAr ? 'المؤلف / الجهة الناشرة' : 'Author / Publisher'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:30%;">${isAr ? 'ملخص محتوى المعلومات' : 'Summary of Information'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:12%;">${isAr ? 'تاريخ النشر' : 'Pub. Date'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:20%;">${isAr ? 'الرابط أو بيانات النشر' : 'URL / Publication Info'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:12%;">${isAr ? 'تاريخ الاطلاع' : 'Accessed'}</th>
            </tr>
          </thead>
          <tbody>
            ${sources
              .map(
                (s, i) => `
              <tr>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px; text-align:center; font-weight:700;">${i + 1}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px;">${handSpan(s.author, dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px;">${handSpan(s.summary, dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px; text-align:center;">${handSpan(s.date, 'ltr', 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px; word-break:break-all;">${handSpan(s.link, s.link.startsWith('http') ? 'ltr' : dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:5px; text-align:center;">${handSpan(s.viewed, dir, 'sm')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0;">
          ${isAr ? 'ثالثاً: التحقق من موثوقية المصادر' : '3. Source Credibility Verification'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:9.8px; text-align:center;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG};">
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:14%;">${isAr ? 'المصدر' : 'Source'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:15%;">${isAr ? 'المؤلف واضح؟' : 'Clear Author?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:14%;">${isAr ? 'حديث ومناسب؟' : 'Recent?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:15%;">${isAr ? 'يستند لأدلة؟' : 'Evidence-Based?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:14%;">${isAr ? 'مرتبط بسؤالي؟' : 'Relevant?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:28%;">${isAr ? 'القرار ومبرراته' : 'Decision & Rationale'}</th>
            </tr>
          </thead>
          <tbody>
            ${[1, 2, 3]
              .map(
                (n) => `
              <tr>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px; font-weight:700;">${isAr ? `المصدر ${n}` : `Source ${n}`}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? '☑ نعم ☐ لا' : '☑ Yes ☐ No', dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? '☑ نعم ☐ لا' : '☑ Yes ☐ No', dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? '☑ نعم ☐ لا' : '☑ Yes ☐ No', dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? '☑ نعم ☐ لا' : '☑ Yes ☐ No', dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px; text-align:${align};">${handSpan(isAr ? 'معتمد؛ جهة رسمية موثوقة.' : 'Approved; accredited official source.', dir, 'sm')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? `الجلسة الثانية (فردي 1/3) — ${escapeHtml(member.name)}` : `Session 2 (Individual 1/3) — ${escapeHtml(member.name)}`}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

function buildSession2IndividualPage2Html(
  order: ResearchOrder,
  item: ResearchOrderItem,
  memberIndex: number,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const font = getFontStack(item.language);
  const member = order.members[memberIndex];

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:22px 38px 18px 38px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap">
        ${renderSession2Header(isAr, isAr ? 'استكمال الاستمارة الفردية (2 من 3)' : 'Individual Form Continued (2 of 3)')}

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0;">
          ${isAr ? 'رابعاً: جدول الأدلة — من المعلومة إلى الدليل' : '4. Evidence Table — From Claim to Proof'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:9.8px; margin-bottom:12px;">
          <thead>
            <tr style="background:#1b4f7a; color:#ffffff;">
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:28%;">${isAr ? 'المعلومة أو الادعاء' : 'Claim / Finding'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:30%;">${isAr ? 'الدليل / البيانات التي تسنده' : 'Supporting Evidence'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:24%;">${isAr ? 'المصدر والرابط' : 'Source / Link'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:18%; text-align:center;">${isAr ? 'مدى الصلة' : 'Relevance'}</th>
            </tr>
          </thead>
          <tbody>
            ${[1, 2, 3, 4]
              .map(
                (i) => `
              <tr>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? `نقطة رئيسية رقم (${i}) مرتبطة بالسؤال الفرعي.` : `Key finding (${i}) related to the sub-question.`, dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'بيانات موثقة ومقارنة بأمثلة واقعية من المقرر.' : 'Verified data supported by curriculum examples.', dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(i === 1 ? (isAr ? 'كتاب الوزارة' : 'MoE Textbook') : i === 2 ? 'ekb.eg' : i === 3 ? 'bibalex.org' : (isAr ? 'الاستبيان الميداني' : 'Field Survey'), i === 2 || i === 3 ? 'ltr' : dir, 'sm')}</td>
                <td style="border:1px solid ${BORDER_DARK}; padding:7px; text-align:center;">${handSpan(isAr ? '☑ مباشرة ☐ جزئية' : '☑ Direct ☐ Partial', dir, 'sm')}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? 'خامساً: تصنيف ما جمعته من معلومات' : '5. Classifying Collected Information'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10px; margin-bottom:12px;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG};">
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:28%;">${isAr ? 'المحور / الفكرة الرئيسية' : 'Main Axis / Idea'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:40%;">${isAr ? 'أهم المعلومات والأدلة' : 'Key Information & Evidence'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:6px; width:32%;">${isAr ? 'ما الذي أحتاج إلى استكماله؟' : 'What Still Needs Completion?'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:9px;">${handSpan(member.subQuestion || (isAr ? 'المحور الفرعي' : 'Sub-question axis'), dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:9px;">${handSpan(isAr ? 'تجميع التعريفات الأساسية والأدلة الرسمية مع نتائج الاستبيان.' : 'Core definitions, official evidence, and survey outputs.', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:9px;">${handSpan(isAr ? 'الربط النهائي مع توصيات الفريق ومراجعة الصياغة.' : 'Final synthesis with team recommendations and editing.', dir, 'sm')}</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? 'سادساً: مقارنة المصادر والتفكير النقدي' : '6. Comparing Sources & Critical Thinking'}
        </div>
        <div style="border:1px solid ${BORDER_DARK}; border-radius:4px; padding:10px 12px; font-size:10.5px; line-height:1.7;">
          <div style="margin-bottom:8px;">
            <strong>${isAr ? '1. هل وجدت معلومات متفقة أو متعارضة بين المصادر؟' : '1. Did you find agreeing or conflicting info?'}</strong><br/>
            ${handSpan(isAr ? 'معظم المصادر الرسمية متفقة على المفاهيم الأساسية، وعند وجود اختلاف بسيط في الأرقام تم الاعتماد على المصدر الأحدث والأكثر توثيقاً.' : 'Official sources agreed on core concepts; minor figure differences were resolved using the most recent accredited source.', dir, 'sm')}
          </div>
          <div style="margin-bottom:8px;">
            <strong>${isAr ? '2. هل وجدت معلومة لا يمكن التحقق منها؟ وماذا فعلت؟' : '2. Unverifiable info encountered?'}</strong><br/>
            ${handSpan(isAr ? 'نعم، استبعدت المنشورات غير المنسوبة لجهة رسمية أو بدون تاريخ نشر.' : 'Yes; excluded posts lacking an official author or publication date.', dir, 'sm')}
          </div>
          <div>
            <strong>${isAr ? '3. ما أهم استنتاج أولي توصلت إليه حتى الآن؟' : '3. Key preliminary conclusion?'}</strong><br/>
            ${handSpan(isAr ? 'الاعتماد على الأدلة الموثقة مع الاستبيان الميداني يرفع دقة النتائج ووضوح التوصيات.' : 'Combining verified references with field survey data improves accuracy and clarity.', dir, 'sm')}
          </div>
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? `الجلسة الثانية (فردي 2/3) — ${escapeHtml(member.name)}` : `Session 2 (Individual 2/3) — ${escapeHtml(member.name)}`}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

function buildSession2IndividualPage3Html(
  order: ResearchOrder,
  item: ResearchOrderItem,
  memberIndex: number,
  pageNo: number,
  totalPages: number
): string {
  const isAr = item.language === 'ar';
  const dir: 'rtl' | 'ltr' = isAr ? 'rtl' : 'ltr';
  const font = getFontStack(item.language);
  const member = order.members[memberIndex];

  const checklist = isAr
    ? [
        'تنفيذ التعديلات المتبقية على خطة المشروع وتحديث الجدول الزمني',
        'إعداد قائمة بالمصادر التي تم الرجوع إليها وتوثيق بياناتها',
        'جمع مادة علمية أولية مرتبطة بالسؤال الفرعي وتصنيفها في محاور',
        'استكمال جدول الأدلة: المعلومة، والدليل، والمصدر، ومدى الصلة',
        'تحديد المعلومات الناقصة والأسئلة التي تحتاج إلى مناقشة مع المعلم',
        'عدم تنفيذ مقابلات أو استبيانات ميدانية قبل مراجعة الخطة والحصول على الموافقات',
      ]
    : [
        'Complete remaining plan revisions and update the timeline',
        'Prepare the documented list of consulted sources',
        'Gather initial material linked to the sub-question and classify it',
        'Complete the evidence table (claim, proof, source, relevance)',
        'Identify missing info and questions for teacher review',
        'Wait for plan approval before conducting field interviews or surveys',
      ];

  return `
    <div dir="${dir}" style="width:${A4_WIDTH_PX}px; height:${A4_HEIGHT_PX}px; box-sizing:border-box; padding:22px 38px 18px 38px; background:#ffffff; color:${INK_DARK}; font-family:${font}; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden;">
      <div class="pdf-body-wrap">
        ${renderSession2Header(isAr, isAr ? 'استكمال الاستمارة الفردية (3 من 3)' : 'Individual Form Continued (3 of 3)')}

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:6px 0 4px 0;">
          ${isAr ? 'سابعاً: استخدام أدوات الذكاء الاصطناعي (عند الاستعانة بها)' : '7. Use of AI Tools (If Applicable)'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:9.8px; margin-bottom:10px;">
          <thead>
            <tr style="background:${TABLE_HEADER_BG};">
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:20%;">${isAr ? 'هل استخدمت أداة ذكاء اصطناعي؟' : 'Used AI Tool?'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:22%;">${isAr ? 'اسم الأداة' : 'Tool Name'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:28%;">${isAr ? 'الغرض من الاستخدام' : 'Purpose'}</th>
              <th style="border:1px solid ${BORDER_DARK}; padding:5px; width:30%;">${isAr ? 'كيف تحققت من الناتج؟' : 'How Verified?'}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px; text-align:center;">${handSpan(isAr ? '☑ نعم ☐ لا' : '☑ Yes ☐ No', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'مساعد بحثي ذكي' : 'AI Research Assistant', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'تنظيم الأفكار وصياغة الأسئلة.' : 'Organizing ideas & wording.', dir, 'sm')}</td>
              <td style="border:1px solid ${BORDER_DARK}; padding:7px;">${handSpan(isAr ? 'الرجوع لكتاب الوزارة وبنك المعرفة المصري.' : 'Cross-checked with textbook & EKB.', dir, 'sm')}</td>
            </tr>
          </tbody>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? 'ثامناً: ما الذي أنجزته؟ وما الذي أحتاج إليه؟' : '8. Progress & Support Needed'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10px; margin-bottom:10px;">
          <tr>
            <td style="border:1px solid ${BORDER_DARK}; padding:6px; width:33%;"><strong>${isAr ? 'ما أنجزته:' : 'Completed:'}</strong><br/>${handSpan(isAr ? 'جمع المصادر الأولية وبناء جدول الأدلة.' : 'Initial sources & evidence table.', dir, 'sm')}</td>
            <td style="border:1px solid ${BORDER_DARK}; padding:6px; width:33%;"><strong>${isAr ? 'الصعوبات:' : 'Challenges:'}</strong><br/>${handSpan(isAr ? 'تنظيم الوقت والفرز بين المصادر.' : 'Time management & source filtering.', dir, 'sm')}</td>
            <td style="border:1px solid ${BORDER_DARK}; padding:6px; width:34%;"><strong>${isAr ? 'ما أحتاجه من المعلم:' : 'Teacher Help Needed:'}</strong><br/>${handSpan(isAr ? 'مراجعة مسودة السؤال الفرعي قبل التحليل.' : 'Reviewing sub-question draft.', dir, 'sm')}</td>
          </tr>
        </table>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? 'تاسعاً: مهامي قبل الجلسة الثالثة' : '9. Tasks Before Session 3'}
        </div>
        <div style="border:1px solid ${BORDER_DARK}; border-radius:4px; padding:8px 12px; font-size:10px; line-height:1.85; margin-bottom:10px;">
          ${checklist.map((itemText) => `<div><span style="color:${HANDWRITING_COLOR}; font-weight:700;">☑</span> ${itemText}</div>`).join('')}
        </div>

        <div style="font-size:11px; font-weight:700; color:#1e3a5f; margin:8px 0 4px 0;">
          ${isAr ? 'عاشراً: ملاحظات المعلم والتغذية الراجعة' : '10. Teacher Notes & Feedback'}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:10px; margin-bottom:14px;">
          <tr><td style="border:1px solid ${BORDER_DARK}; padding:7px; height:34px;"><strong>${isAr ? 'نقاط قوة في العمل:' : 'Strengths:'}</strong></td></tr>
          <tr><td style="border:1px solid ${BORDER_DARK}; padding:7px; height:34px;"><strong>${isAr ? 'التعديلات أو الاستكمالات المطلوبة:' : 'Required Revisions:'}</strong></td></tr>
          <tr><td style="border:1px solid ${BORDER_DARK}; padding:7px; height:34px;"><strong>${isAr ? 'ما سيتم مراجعته في الجلسة التالية:' : 'Next Session Review:'}</strong></td></tr>
        </table>

        <table style="width:100%; font-size:10.5px; margin-top:8px;">
          <tr>
            <td style="width:50%; padding:4px 0;"><strong>${isAr ? 'اسم المعلم المشرف:' : 'Supervisor Name:'}</strong> ______________________</td>
            <td style="width:50%; padding:4px 0;"><strong>${isAr ? 'التاريخ:' : 'Date:'}</strong> ______________________</td>
          </tr>
          <tr>
            <td style="width:50%; padding:10px 0 0 0;"><strong>${isAr ? 'توقيع المعلم:' : 'Teacher Signature:'}</strong> ______________________</td>
            <td style="width:50%; padding:10px 0 0 0;"><strong>${isAr ? 'توقيع الطالب:' : 'Student Signature:'}</strong> ______________________</td>
          </tr>
        </table>
      </div>

      <div style="display:flex; justify-content:space-between; font-size:9.5px; color:${INK_MUTED}; border-top:1px solid ${BORDER_LIGHT}; padding-top:4px;">
        <span>${isAr ? `الجلسة الثانية (فردي 3/3) — ${escapeHtml(member.name)}` : `Session 2 (Individual 3/3) — ${escapeHtml(member.name)}`}</span>
        <span style="font-weight:700; color:${INK_DARK};">${isAr ? `صفحة ${pageNo} من ${totalPages}` : `Page ${pageNo} of ${totalPages}`}</span>
      </div>
    </div>
  `;
}

// -----------------------------------------------------------------------------
// Pagination Engine
// -----------------------------------------------------------------------------
interface PaginationTrialResult {
  profile: BodyStyleProfile;
  pages: MeasuredPiece[][];
  sectionPageOffsets: Array<{ title: string; subtitle?: string; offsetPageIndex: number }>;
  lastPageFillRatio: number;
}

async function runPaginationTrial(
  host: HTMLElement,
  item: ResearchOrderItem,
  atoms: FlowAtom[],
  profile: BodyStyleProfile,
  breakBeforeSections: boolean
): Promise<PaginationTrialResult> {
  const isAr = item.language === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';
  const font = getFontStack(item.language);
  const align = isAr ? 'right' : 'left';

  const container = document.createElement('div');
  container.setAttribute('dir', dir);
  container.style.width = `${profile.contentWidthPx}px`;
  container.style.boxSizing = 'border-box';
  container.style.fontFamily = font;
  container.style.color = INK_DARK;
  container.style.background = '#ffffff';
  container.style.position = 'relative';

  container.innerHTML = atoms
    .map(
      (atom, idx) =>
        `<div data-atom-idx="${idx}" style="display:flow-root;">${buildAtomHtml(atom, isAr, align, profile, false)}</div>`
    )
    .join('');

  host.innerHTML = '';
  host.appendChild(container);
  await new Promise((r) => setTimeout(r, 12));

  const pieces: MeasuredPiece[] = [];
  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i];
    const wrapper = container.querySelector(`[data-atom-idx="${i}"]`) as HTMLElement | null;
    if (!wrapper) continue;

    if (atom.kind === 'table') {
      const tableEl = wrapper.querySelector('table') as HTMLTableElement | null;
      const theadEl = tableEl?.querySelector('thead') as HTMLElement | null;
      const thEls = Array.from(tableEl?.querySelectorAll('thead th') || []) as HTMLElement[];
      const trEls = Array.from(tableEl?.querySelectorAll('tbody tr') || []) as HTMLElement[];
      if (!tableEl || !theadEl) continue;

      const totalW = Math.max(tableEl.getBoundingClientRect().width, 1);
      const colPercents = thEls.map((th) => ((th.getBoundingClientRect().width / totalW) * 100).toFixed(2));
      const colGroupHtml =
        colPercents.length > 0
          ? `<colgroup>${colPercents.map((p) => `<col style="width:${p}%;">`).join('')}</colgroup>`
          : '';

      const theadHeight = Math.ceil(theadEl.getBoundingClientRect().height) + 1;
      const theadHtml = theadEl.innerHTML;

      if (trEls.length === 0) {
        pieces.push({
          html: '',
          height: theadHeight + profile.tableGap,
          kind: 'table_row',
          keepWithNext: false,
          tableMeta: {
            tableId: atom.tableId,
            theadHtml,
            theadHeight,
            colGroupHtml,
            rowHtml: '',
            rowIndex: 0,
            isLastRow: true,
          },
        });
      } else {
        trEls.forEach((tr, rIdx) => {
          const rowH = Math.ceil(tr.getBoundingClientRect().height) + 1;
          pieces.push({
            html: '',
            height: rowH,
            kind: 'table_row',
            keepWithNext: false,
            tableMeta: {
              tableId: atom.tableId,
              theadHtml,
              theadHeight,
              colGroupHtml,
              rowHtml: tr.outerHTML,
              rowIndex: rIdx,
              isLastRow: rIdx === trEls.length - 1,
            },
          });
        });
      }
      continue;
    }

    const h = Math.ceil(wrapper.getBoundingClientRect().height);
    if (atom.kind === 'section_header') {
      pieces.push({
        html: buildAtomHtml(atom, isAr, align, profile, false),
        isTopHtml: buildAtomHtml(atom, isAr, align, profile, true),
        height: h,
        kind: 'section_header',
        sectionId: atom.sectionId,
        tocTitle: atom.tocTitle,
        tocSubtitle: atom.tocSubtitle,
        keepWithNext: true,
      });
    } else {
      pieces.push({
        html: buildAtomHtml(atom, isAr, align, profile, false),
        isTopHtml:
          atom.kind === 'h2' || atom.kind === 'h3'
            ? buildAtomHtml(atom, isAr, align, profile, true)
            : undefined,
        height: h,
        kind: atom.kind,
        keepWithNext: atom.keepWithNext,
      });
    }
  }

  const pages: MeasuredPiece[][] = [];
  const sectionPageOffsets: Array<{ title: string; subtitle?: string; offsetPageIndex: number }> = [];
  let current: MeasuredPiece[] = [];
  let usedH = 0;
  let lastPageUsedH = 0;
  let openTableId: string | null = null;

  const pushPage = () => {
    if (current.length > 0) {
      lastPageUsedH = usedH;
      pages.push(current);
      current = [];
      usedH = 0;
      openTableId = null;
    }
  };

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];

    if (breakBeforeSections && piece.kind === 'section_header' && current.length > 0) {
      pushPage();
    }

    let overheadH = 0;
    if (piece.kind === 'table_row' && piece.tableMeta) {
      if (openTableId !== piece.tableMeta.tableId) {
        overheadH = piece.tableMeta.theadHeight + (current.length === 0 ? profile.tableGap : profile.tableGap * 2);
      }
      if (piece.tableMeta.isLastRow) {
        overheadH += profile.tableGap;
      }
    }

    let minNextH = 0;
    if (piece.keepWithNext && pieces[i + 1]) {
      const next = pieces[i + 1];
      if (next.kind === 'table_row' && next.tableMeta) {
        minNextH = next.tableMeta.theadHeight + next.height + profile.tableGap * 2;
      } else if (next.keepWithNext && pieces[i + 2]) {
        const afterNext = pieces[i + 2];
        minNextH =
          next.height +
          (afterNext.kind === 'table_row' && afterNext.tableMeta
            ? afterNext.tableMeta.theadHeight + afterNext.height + profile.tableGap * 2
            : Math.min(afterNext.height, 48));
      } else {
        minNextH = Math.min(next.height, 64);
      }
    }

    const topSavings =
      current.length === 0 && piece.isTopHtml
        ? piece.kind === 'section_header'
          ? profile.secTopMargin
          : piece.kind === 'h2'
            ? profile.h2Top
            : profile.h3Top
        : 0;
    const effectivePieceH = Math.max(10, piece.height - topSavings);

    if (current.length > 0 && usedH + overheadH + effectivePieceH + minNextH > profile.maxBodyHeightPx) {
      pushPage();
      if (piece.kind === 'table_row' && piece.tableMeta) {
        overheadH = piece.tableMeta.theadHeight + profile.tableGap + (piece.tableMeta.isLastRow ? profile.tableGap : 0);
      } else {
        overheadH = 0;
      }
    }

    if (piece.kind === 'section_header' && piece.tocTitle) {
      sectionPageOffsets.push({
        title: piece.tocTitle,
        subtitle: piece.tocSubtitle,
        offsetPageIndex: pages.length,
      });
    }

    const finalTopSavings =
      current.length === 0 && piece.isTopHtml
        ? piece.kind === 'section_header'
          ? profile.secTopMargin
          : piece.kind === 'h2'
            ? profile.h2Top
            : profile.h3Top
        : 0;
    current.push(piece);
    usedH += overheadH + Math.max(10, piece.height - finalTopSavings);

    if (piece.kind === 'table_row' && piece.tableMeta) {
      openTableId = piece.tableMeta.isLastRow ? null : piece.tableMeta.tableId;
    } else {
      openTableId = null;
    }
  }

  pushPage();

  const lastPageFillRatio = Math.min(1, lastPageUsedH / Math.max(profile.maxBodyHeightPx, 1));
  return { profile, pages, sectionPageOffsets, lastPageFillRatio };
}

async function measureAndPaginateFlow(
  host: HTMLElement,
  item: ResearchOrderItem,
  atoms: FlowAtom[],
  fixedFrontPages: number
): Promise<PaginationTrialResult> {
  const minBody = Math.max(1, MIN_TOTAL_PAGES - fixedFrontPages);
  const maxBody = Math.max(minBody, MAX_TOTAL_PAGES - fixedFrontPages);
  const idealMinBody = Math.max(minBody, IDEAL_MIN_TOTAL - fixedFrontPages);
  const idealMaxBody = Math.min(maxBody, IDEAL_MAX_TOTAL - fixedFrontPages);
  const idealTargetBody = Math.max(minBody, Math.min(maxBody, IDEAL_TARGET_TOTAL - fixedFrontPages));

  const scoreTrial = (res: PaginationTrialResult): number => {
    const count = res.pages.length;
    const inHardRange = count >= minBody && count <= maxBody;
    const rangePenalty = inHardRange
      ? 0
      : count < minBody
        ? (minBody - count) * 100
        : (count - maxBody) * 100;
    const distFromIdeal = Math.abs(count - idealTargetBody) * 3;
    const sparseLastPenalty = res.lastPageFillRatio < 0.25 ? (0.25 - res.lastPageFillRatio) * 18 : 0;
    const comfortBonus = Math.abs(res.profile.t - 0.62) * 1.5;
    return rangePenalty + distFromIdeal + sparseLastPenalty + comfortBonus;
  };

  let low = 0.0;
  let high = 1.0;
  let best = await runPaginationTrial(host, item, atoms, buildBodyProfile(0.62), false);

  const count0 = best.pages.length;
  if (count0 >= idealMinBody && count0 <= idealMaxBody && best.lastPageFillRatio >= 0.28) {
    return best;
  }

  if (count0 < idealMinBody) {
    low = 0.62;
  } else if (count0 > idealMaxBody) {
    high = 0.62;
  }

  for (let step = 0; step < 6; step++) {
    const mid = Number(((low + high) / 2).toFixed(3));
    const trial = await runPaginationTrial(host, item, atoms, buildBodyProfile(mid), false);
    if (scoreTrial(trial) < scoreTrial(best)) {
      best = trial;
    }
    const c = trial.pages.length;
    if (c >= idealMinBody && c <= idealMaxBody && trial.lastPageFillRatio >= 0.28) {
      best = trial;
      break;
    }
    if (c < idealTargetBody) {
      low = mid;
    } else if (c > idealTargetBody) {
      high = mid;
    } else {
      break;
    }
  }

  if (best.pages.length < minBody) {
    const candidates = [0.72, 0.85, 0.96, 1.0];
    for (const ct of candidates) {
      const trial = await runPaginationTrial(host, item, atoms, buildBodyProfile(ct), true);
      if (trial.pages.length >= minBody && trial.pages.length <= maxBody) {
        return trial;
      }
      if (scoreTrial(trial) < scoreTrial(best)) {
        best = trial;
      }
    }
    if (best.pages.length < minBody) {
      const extraSpacious = buildBodyProfile(1.0);
      extraSpacious.pLine = 2.08;
      extraSpacious.pGap = 17;
      extraSpacious.liGap = 11;
      extraSpacious.padTop = 52;
      extraSpacious.padBottom = 44;
      extraSpacious.maxBodyHeightPx =
        A4_HEIGHT_PX - extraSpacious.padTop - extraSpacious.padBottom - extraSpacious.runningHeaderH - extraSpacious.runningFooterH - 8;
      const trial = await runPaginationTrial(host, item, atoms, extraSpacious, true);
      if (scoreTrial(trial) < scoreTrial(best)) best = trial;
    }
  }

  if (best.pages.length > maxBody) {
    const compact = buildBodyProfile(0.0);
    compact.pSize = 10.6;
    compact.pLine = 1.44;
    compact.pGap = 4;
    compact.liSize = 10.3;
    compact.liLine = 1.38;
    compact.liGap = 2;
    compact.tableSize = 9.4;
    compact.tableLine = 1.3;
    compact.tablePadY = 3;
    compact.tablePadX = 5;
    compact.padTop = 22;
    compact.padBottom = 18;
    compact.padSide = 34;
    compact.contentWidthPx = A4_WIDTH_PX - compact.padSide * 2;
    compact.maxBodyHeightPx =
      A4_HEIGHT_PX - compact.padTop - compact.padBottom - compact.runningHeaderH - compact.runningFooterH - 6;
    const trial = await runPaginationTrial(host, item, atoms, compact, false);
    if (scoreTrial(trial) < scoreTrial(best)) best = trial;
  }

  return best;
}

async function prepareFonts(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.all([
        document.fonts.load(`400 22px 'Aref Ruqaa'`),
        document.fonts.load(`700 22px 'Aref Ruqaa'`),
        document.fonts.load(`400 13px 'IBM Plex Sans Arabic'`),
        document.fonts.load(`700 13px 'IBM Plex Sans Arabic'`),
      ]);
    } catch {
      // Fallback gracefully
    }
    await document.fonts.ready;
  }
}

async function renderPlannedItemsToPdf(
  order: ResearchOrder,
  itemsToRender: Array<{ item: ResearchOrderItem; subjSections: ResearchSection[] }>,
  fileName: string,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  await prepareFonts();

  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${A4_WIDTH_PX}px`;
  host.style.zIndex = '-9999';
  host.style.background = '#ffffff';
  document.body.appendChild(host);

  try {
    onProgress?.(0, 1, 'جاري ضبط الخطوط وتوزيع الصفحات بتوازن...');

    const measuredSubjects: Array<{
      item: ResearchOrderItem;
      scopedMembers: typeof order.members;
      profile: BodyStyleProfile;
      pages: MeasuredPiece[][];
      sectionPageOffsets: Array<{ title: string; subtitle?: string; offsetPageIndex: number }>;
    }> = [];

    for (const entry of itemsToRender) {
      const scopedMembers = getMembersForOrderItem(order.members, entry.item);
      const fixedFrontPages = 1 + scopedMembers.length + 1;
      const atoms = buildSubjectFlowAtoms(order, entry.item, entry.subjSections);
      const trial = await measureAndPaginateFlow(host, entry.item, atoms, fixedFrontPages);
      measuredSubjects.push({
        item: entry.item,
        scopedMembers,
        profile: trial.profile,
        pages: trial.pages,
        sectionPageOffsets: trial.sectionPageOffsets,
      });
    }

    // Include Session 2 pages (1 teamwork + 3 individual per student)
    const totalPages = measuredSubjects.reduce(
      (sum, s) => sum + 1 + s.scopedMembers.length + 1 + s.pages.length + (1 + s.scopedMembers.length * 3),
      0
    );

    const pageHtmlList: Array<{ html: string; profile?: BodyStyleProfile }> = [];
    let pageCounter = 1;

    for (const s of measuredSubjects) {
      const effectiveOrder: ResearchOrder = { ...order, members: s.scopedMembers };
      const isAr = s.item.language === 'ar';

      const teamworkPageNo = pageCounter;
      pageHtmlList.push({
        html: buildTeamworkFormHtml(effectiveOrder, s.item, teamworkPageNo, totalPages),
      });
      pageCounter++;

      const firstIndivPageNo = pageCounter;
      for (let m = 0; m < s.scopedMembers.length; m++) {
        pageHtmlList.push({
          html: buildIndividualFormHtml(effectiveOrder, s.item, m, pageCounter, totalPages),
        });
        pageCounter++;
      }

      const tocPageNo = pageCounter;
      const contentStartPage = tocPageNo + 1;
      const session2TeamworkPageNo = contentStartPage + s.pages.length;

      const tocEntries: Array<{ title: string; subtitle?: string; pageNo: number }> = [
        { title: isAr ? 'استمارة العمل الجماعي (الجلسة الأولى)' : 'Teamwork Form (Session 1)', pageNo: teamworkPageNo },
        ...s.scopedMembers.map((mem, idx) => ({
          title: isAr
            ? `استمارة العمل الفردي — ${mem.name}`
            : `Individual Work Form — ${mem.name}`,
          pageNo: firstIndivPageNo + idx,
        })),
        ...s.sectionPageOffsets.map((sec) => ({
          title: sec.title,
          subtitle: sec.subtitle,
          pageNo: contentStartPage + sec.offsetPageIndex,
        })),
        {
          title: isAr ? 'استمارة الجلسة الثانية (العمل الجماعي + الفردي)' : 'Session 2 Forms (Group + Individual)',
          pageNo: session2TeamworkPageNo,
        },
      ];
      pageHtmlList.push({
        html: buildTocPageHtml(s.item, effectiveOrder, tocEntries, tocPageNo, totalPages),
      });
      pageCounter++;

      for (const pagePieces of s.pages) {
        const bodyHtml = renderPackedPageContentHtml(pagePieces, s.profile);
        pageHtmlList.push({
          html: buildContentPageHtml(s.item, bodyHtml, pageCounter, totalPages, s.profile),
          profile: s.profile,
        });
        pageCounter++;
      }

      // Append Session 2 Forms (1 Group + 3 Individual per student)
      pageHtmlList.push({
        html: buildSession2TeamworkFormHtml(effectiveOrder, s.item, pageCounter++, totalPages),
      });
      for (let m = 0; m < s.scopedMembers.length; m++) {
        pageHtmlList.push({
          html: buildSession2IndividualPage1Html(effectiveOrder, s.item, m, pageCounter++, totalPages),
        });
        pageHtmlList.push({
          html: buildSession2IndividualPage2Html(effectiveOrder, s.item, m, pageCounter++, totalPages),
        });
        pageHtmlList.push({
          html: buildSession2IndividualPage3Html(effectiveOrder, s.item, m, pageCounter++, totalPages),
        });
      }
    }

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    // Verification fingerprint so the 5 EGP Session 2 tool accepts ONLY PDFs generated by our platform
    pdf.setProperties({
      title: `${order.primaryTitle || order.id} | Ektebly`,
      author: 'Ektebly Platform',
      subject: `EKTEBLY_VERIFIED_ORDER:${order.id}`,
      keywords: `ektebly,baccalaureate,verified,${order.id}`,
      creator: 'Ektebly-PDF-Engine-v2',
    });

    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let idx = 0; idx < pageHtmlList.length; idx++) {
      onProgress?.(idx + 1, pageHtmlList.length, `جاري تجهيز صفحة ${idx + 1} من ${pageHtmlList.length}`);
      const pageEntry = pageHtmlList[idx];
      host.innerHTML = pageEntry.html;

      await new Promise((r) => setTimeout(r, 20));

      const pageEl = host.firstElementChild as HTMLElement;
      const wrap = pageEl.querySelector('.pdf-body-wrap') as HTMLElement | null;
      if (wrap && pageEl.scrollHeight > A4_HEIGHT_PX + 2) {
        const reserve = pageEntry.profile
          ? pageEntry.profile.padTop + pageEntry.profile.padBottom + 28
          : 70;
        const availableH = A4_HEIGHT_PX - reserve;
        const ratio = Math.max(0.84, availableH / wrap.scrollHeight);
        wrap.style.transformOrigin = 'top center';
        wrap.style.transform = `scale(${ratio.toFixed(3)})`;
      }

      const canvas = await html2canvas(pageEl, {
        scale: 1.55,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: A4_WIDTH_PX,
        height: A4_HEIGHT_PX,
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.87);
      if (idx > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');

      canvas.width = 0;
      canvas.height = 0;
    }

    const safeFileName = fileName
      .replace(/[\\/:*?"<>|]+/g, '')
      .trim()
      .slice(0, 70);
    pdf.save(`${safeFileName || 'research'}.pdf`);
  } finally {
    document.body.removeChild(host);
  }
}

export async function generateAndDownloadSubjectPdf(
  order: ResearchOrder,
  subjectIndex: number,
  allSections: ResearchSection[],
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  const item = order.items?.[subjectIndex];
  if (!item) {
    throw new Error('لم يتم العثور على بيانات هذه المادة داخل الطلب.');
  }
  const subjSections = allSections
    .filter((s) => s.subjectIndex === subjectIndex)
    .sort((a, b) => a.sectionIndex - b.sectionIndex);
  await renderPlannedItemsToPdf(
    order,
    [{ item, subjSections }],
    `اكتب-لي-${item.subjectLabel}-${item.researchTitle || order.id}`,
    onProgress
  );
}

export async function generateAndDownloadOrderPdf(
  order: ResearchOrder,
  allSections: ResearchSection[],
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  const items = order.items && order.items.length > 0 ? order.items : [
    {
      subjectId: 'primary',
      subjectLabel: order.primarySubject,
      language: order.primaryLanguage,
      researchTitle: order.primaryTitle,
      mainQuestion: '',
    },
  ];

  const itemsToRender = items.map((item, idx) => ({
    item,
    subjSections: allSections
      .filter((s) => s.subjectIndex === idx)
      .sort((a, b) => a.sectionIndex - b.sectionIndex),
  }));

  await renderPlannedItemsToPdf(
    order,
    itemsToRender,
    `اكتب-لي-${order.primaryTitle || order.id}`,
    onProgress
  );
}

// Standalone Export for the "5 EGP Session 2 Only" Service
export async function generateAndDownloadSession2Pdf(
  order: ResearchOrder,
  item: ResearchOrderItem,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<void> {
  await prepareFonts();
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = `${A4_WIDTH_PX}px`;
  host.style.zIndex = '-9999';
  host.style.background = '#ffffff';
  document.body.appendChild(host);

  try {
    const members = order.members || [];
    const totalPages = 1 + members.length * 3;
    const htmlPages: string[] = [];
    let p = 1;

    htmlPages.push(buildSession2TeamworkFormHtml(order, item, p++, totalPages));
    for (let m = 0; m < members.length; m++) {
      htmlPages.push(buildSession2IndividualPage1Html(order, item, m, p++, totalPages));
      htmlPages.push(buildSession2IndividualPage2Html(order, item, m, p++, totalPages));
      htmlPages.push(buildSession2IndividualPage3Html(order, item, m, p++, totalPages));
    }

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    pdf.setProperties({
      title: `Session 2 - ${item.researchTitle}`,
      author: 'Ektebly Platform',
      subject: `EKTEBLY_VERIFIED_SESSION2:${order.id}`,
      keywords: `ektebly,session2,baccalaureate,${order.id}`,
      creator: 'Ektebly-PDF-Engine-v2',
    });

    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();

    for (let idx = 0; idx < htmlPages.length; idx++) {
      onProgress?.(idx + 1, htmlPages.length, `جاري تجهيز صفحة ${idx + 1} من ${htmlPages.length}`);
      host.innerHTML = htmlPages[idx];
      await new Promise((r) => setTimeout(r, 20));
      const pageEl = host.firstElementChild as HTMLElement;
      const canvas = await html2canvas(pageEl, {
        scale: 1.55,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: A4_WIDTH_PX,
        height: A4_HEIGHT_PX,
      });
      const imgData = canvas.toDataURL('image/jpeg', 0.87);
      if (idx > 0) pdf.addPage();
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
      canvas.width = 0;
      canvas.height = 0;
    }

    pdf.save(`اكتب-لي-الجلسة-الثانية-${order.id}.pdf`);
  } finally {
    document.body.removeChild(host);
  }
}
