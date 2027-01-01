import { LogOut } from 'lucide-react';

export type ActiveTab = 'single' | 'bundle4' | 'session2' | 'orders' | 'admin';

interface NavbarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  userName: string;
  isAdmin: boolean;
  onSignOut: () => void;
}

const DECOR_LIGHTS = Array.from({ length: 24 }, (_, i) => {
  const palette = [
    'bg-[#2DD4BF] shadow-[0_0_8px_#2DD4BF]',
    'bg-[#FBBF24] shadow-[0_0_8px_#FBBF24]',
    'bg-[#F472B6] shadow-[0_0_8px_#F472B6]',
    'bg-[#60A5FA] shadow-[0_0_8px_#60A5FA]',
  ];
  return palette[i % palette.length];
});

export function Navbar({ activeTab, onChangeTab, userName, isAdmin, onSignOut }: NavbarProps) {
  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'single', label: 'مادة واحدة' },
    { id: 'bundle4', label: 'باكج البكالوريا (4 مواد)' },
    { id: 'session2', label: 'الجلسة الثانية (5 ج)' },
    { id: 'orders', label: 'طلباتي' },
  ];

  // Strictly visible ONLY to authenticated verified admins — completely absent from DOM otherwise
  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'لوحة التحكم' });
  }

  return (
    <header className="sticky top-0 z-40 bg-[#111726]/90 backdrop-blur-md border-b border-white/[0.08] overflow-hidden">
      {/* Top 2027 Festive Garland / Lights */}
      <div
        aria-hidden="true"
        className="relative h-[5px] w-full flex items-center justify-around px-2 bg-gradient-to-r from-[#2DD4BF]/20 via-[#FBBF24]/25 to-[#2DD4BF]/20 border-b border-white/[0.06] pointer-events-none"
      >
        {DECOR_LIGHTS.map((colorClass, idx) => (
          <span
            key={idx}
            className={`w-1.5 h-1.5 rounded-full animate-pulse ${colorClass} ${idx % 2 === 1 ? 'hidden sm:inline-block' : ''}`}
            style={{ animationDelay: `${(idx % 5) * 0.25}s` }}
          />
        ))}
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-[52px] md:h-[70px] flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark + 2027 Badge + Desktop Nav */}
        <div className="flex items-center gap-6 lg:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onChangeTab('single')}
            className="flex items-center gap-2 text-xl md:text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer font-[var(--font-display)]"
          >
            <span>اكتب لي</span>
            <span className="text-[10px] md:text-[11px] font-black px-1.5 py-0.5 rounded-full bg-gradient-to-r from-[#FBBF24]/20 to-[#2DD4BF]/20 border border-[#FBBF24]/40 text-[#FCD34D] leading-none">
              2027 ✨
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
                    <span className="absolute right-0 left-0 -bottom-[17px] h-[2px] bg-[#2DD4BF] shadow-[0_0_10px_#2DD4BF]" />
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
