import { LogOut } from 'lucide-react';

export type ActiveTab = 'single' | 'bundle4' | 'library' | 'session2' | 'orders' | 'admin';

interface NavbarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  userName: string;
  isAdmin: boolean;
  onSignOut: () => void;
}

const CHRISTMAS_LIGHTS = [
  { color: '#EF4444', glow: 'rgba(239,68,68,0.85)', delay: '0s' },
  { color: '#FBBF24', glow: 'rgba(251,191,36,0.85)', delay: '0.4s' },
  { color: '#10B981', glow: 'rgba(16,185,129,0.85)', delay: '0.8s' },
  { color: '#F8FAFC', glow: 'rgba(248,250,252,0.85)', delay: '1.2s' },
];

export function Navbar({ activeTab, onChangeTab, userName, isAdmin, onSignOut }: NavbarProps) {
  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'single', label: 'مادة واحدة' },
    { id: 'bundle4', label: 'باكج البكالوريا (4 مواد)' },
    { id: 'library', label: 'المكتبة' },
    { id: 'session2', label: 'الجلسة الثانية (5 ج)' },
    { id: 'orders', label: 'طلباتي' },
  ];

  // Strictly visible ONLY to authenticated verified admins — completely absent from DOM otherwise
  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'لوحة التحكم' });
  }

  return (
    <header className="sticky top-0 z-40 bg-[#111726]/95 backdrop-blur-md border-b border-white/[0.08]">
      {/* سلك لمبات كريسماس رقيق ومرتب في أعلى الشريط فقط */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative w-full h-[14px] flex items-start justify-around px-3 border-t border-white/15 bg-gradient-to-b from-white/[0.06] to-transparent overflow-hidden"
      >
        {/* السلك */}
        <div className="absolute top-[2px] inset-x-0 h-[1px] bg-white/25" />

        {Array.from({ length: 18 }).map((_, i) => {
          const light = CHRISTMAS_LIGHTS[i % CHRISTMAS_LIGHTS.length];
          return (
            <div
              key={i}
              className={`relative flex flex-col items-center ${i % 2 === 1 ? 'hidden sm:flex' : 'flex'}`}
            >
              {/* قاعدة اللمبة */}
              <div className="w-[4px] h-[3px] bg-slate-400/80 rounded-t-[1px]" />
              {/* اللمبة نفسها */}
              <div
                className="w-[6px] h-[8px] rounded-full animate-pulse"
                style={{
                  backgroundColor: light.color,
                  boxShadow: `0 0 8px 1px ${light.glow}`,
                  animationDelay: light.delay,
                  animationDuration: '2s',
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-8 h-[52px] md:h-[64px] flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark with Santa Hat + Desktop Nav */}
        <div className="flex items-center gap-6 lg:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onChangeTab('single')}
            className="relative flex items-center gap-2 text-xl md:text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer font-[var(--font-display)]"
          >
            <span className="relative inline-block">
              اكتب لي
              {/* طاقية بابا نويل صغيرة فوق اللوجو */}
              <svg
                viewBox="0 0 36 28"
                aria-hidden="true"
                className="pointer-events-none absolute -top-3.5 -right-2.5 w-6 h-5 rotate-12 drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
              >
                {/* الجسم الأحمر للطاقية */}
                <path
                  d="M4,20 C8,6 22,2 30,10 C25,10 21,13 19,20 Z"
                  fill="#EF4444"
                />
                {/* الفرو الأبيض */}
                <rect x="2" y="18" width="21" height="5" rx="2.5" fill="#F8FAFC" />
                {/* الكورة البيضاء */}
                <circle cx="30" cy="11" r="3" fill="#F8FAFC" />
              </svg>
            </span>

            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/15 border border-red-400/30 text-red-200 leading-none">
              2027 🎄
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeTab(item.id)}
                  className={`relative py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'text-[#2DD4BF] font-bold'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span className="absolute right-0 left-0 -bottom-[14px] h-[2px] bg-[#2DD4BF] shadow-[0_0_10px_#2DD4BF]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Zone 3: User Tag & Sign Out */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span
            className="hidden sm:inline-block font-mono text-xs text-[#94A3B8] bg-white/[0.04] border border-white/[0.08] px-3 py-1.5 rounded-md max-w-[160px] truncate"
            title={userName}
          >
            {userName}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 md:px-3.5 md:py-1.5 text-xs font-bold bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] border border-white/20 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>
    </header>
  );
}
