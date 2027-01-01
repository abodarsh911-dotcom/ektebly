import { LogOut } from 'lucide-react';

export type ActiveTab = 'single' | 'bundle4' | 'session2' | 'orders' | 'admin';

interface NavbarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  userName: string;
  isAdmin: boolean;
  onSignOut: () => void;
}

function FestiveGarland() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-[68px] md:h-[88px] overflow-visible z-20"
    >
      <svg
        viewBox="0 0 1200 84"
        preserveAspectRatio="none"
        className="w-full h-full overflow-visible"
      >
        <defs>
          <filter id="bulbGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* الحبل الأول (نازل بدوارية أعمق وتحت حافة الشريط بسنة) */}
        <path
          d="M0,2 Q150,82 300,2 T600,2 T900,2 T1200,2"
          fill="none"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="1.4"
        />

        {/* الحبل الثاني (متداخل مع الأول ورايق أكتر) */}
        <path
          d="M0,8 Q100,56 200,8 T400,8 T600,8 T800,8 T1000,8 T1200,8"
          fill="none"
          stroke="rgba(45,212,191,0.42)"
          strokeWidth="1.2"
        />

        {/* مثلثات الزينة الملونة (أعلام) نازلة من الحبل الأول */}
        {[
          { x: 40, y: 20, color: '#2DD4BF' },
          { x: 85, y: 34, color: '#FBBF24' },
          { x: 135, y: 42, color: '#F472B6' },
          { x: 185, y: 38, color: '#60A5FA' },
          { x: 235, y: 24, color: '#34D399' },
          { x: 340, y: 20, color: '#FBBF24' },
          { x: 385, y: 34, color: '#2DD4BF' },
          { x: 435, y: 42, color: '#A78BFA' },
          { x: 485, y: 38, color: '#F472B6' },
          { x: 535, y: 24, color: '#60A5FA' },
          { x: 640, y: 20, color: '#F472B6' },
          { x: 685, y: 34, color: '#34D399' },
          { x: 735, y: 42, color: '#FBBF24' },
          { x: 785, y: 38, color: '#2DD4BF' },
          { x: 835, y: 24, color: '#A78BFA' },
          { x: 940, y: 20, color: '#60A5FA' },
          { x: 985, y: 34, color: '#FBBF24' },
          { x: 1035, y: 42, color: '#2DD4BF' },
          { x: 1085, y: 38, color: '#F472B6' },
          { x: 1135, y: 24, color: '#34D399' },
        ].map((flag, i) => (
          <polygon
            key={`flag-${i}`}
            points={`${flag.x - 8},${flag.y - 3} ${flag.x + 8},${flag.y - 3} ${flag.x},${flag.y + 15}`}
            fill={flag.color}
            opacity="0.9"
          />
        ))}

        {/* لمبات مضيئة متلألئة على طول الأحبال */}
        {[
          { x: 62, y: 30, color: '#FDE047', delay: '0s' },
          { x: 150, y: 44, color: '#2DD4BF', delay: '0.4s' },
          { x: 255, y: 22, color: '#F472B6', delay: '0.8s' },
          { x: 360, y: 30, color: '#60A5FA', delay: '0.2s' },
          { x: 450, y: 44, color: '#FDE047', delay: '0.6s' },
          { x: 555, y: 22, color: '#34D399', delay: '1s' },
          { x: 660, y: 30, color: '#F472B6', delay: '0.3s' },
          { x: 750, y: 44, color: '#2DD4BF', delay: '0.7s' },
          { x: 855, y: 22, color: '#FDE047', delay: '0.1s' },
          { x: 960, y: 30, color: '#A78BFA', delay: '0.5s' },
          { x: 1050, y: 44, color: '#F472B6', delay: '0.9s' },
          { x: 1155, y: 22, color: '#2DD4BF', delay: '0.4s' },
        ].map((bulb, i) => (
          <circle
            key={`bulb-${i}`}
            cx={bulb.x}
            cy={bulb.y}
            r="3.5"
            fill={bulb.color}
            filter="url(#bulbGlow)"
            className="animate-pulse"
            style={{ animationDelay: bulb.delay }}
          />
        ))}
      </svg>
    </div>
  );
}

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
    <header className="sticky top-0 z-40 bg-[#111726]/92 backdrop-blur-md border-b border-white/[0.08] overflow-visible">
      {/* أحبال الزينة المتدلية بدوارية وتعدي الشريط بسنة */}
      <FestiveGarland />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-8 h-[56px] md:h-[74px] pt-2 md:pt-2.5 flex items-center justify-between gap-4 sm:gap-8">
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
