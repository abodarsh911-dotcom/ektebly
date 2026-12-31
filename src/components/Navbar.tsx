import { LogOut } from 'lucide-react';

export type ActiveTab = 'single' | 'bundle4' | 'session2' | 'orders' | 'admin';

interface NavbarProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  userName: string;
  isAdmin: boolean;
  onSignOut: () => void;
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
    <header className="sticky top-0 z-40 bg-[#111726]/90 backdrop-blur-md border-b border-white/[0.08]">
      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-[70px] flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand Wordmark + Desktop Nav */}
        <div className="flex items-center gap-6 lg:gap-8 min-w-0">
          <button
            type="button"
            onClick={() => onChangeTab('single')}
            className="text-2xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer font-[var(--font-display)]"
          >
            اكتب لي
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
        <div className="flex items-center gap-3 shrink-0">
          <span
            className="hidden sm:inline-block font-mono text-xs text-[#94A3B8] bg-white/[0.04] border border-white/[0.08] px-3 py-1.5 rounded-md max-w-[160px] truncate"
            title={userName}
          >
            {userName}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#94A3B8] hover:text-white border border-white/[0.08] hover:border-white/20 hover:bg-white/[0.04] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Compact Mobile Navigation Row */}
      <nav className="md:hidden flex items-center gap-1.5 overflow-x-auto px-3 pb-2.5 pt-1 border-t border-white/[0.06]">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#2DD4BF] text-[#0B0F17]'
                  : 'text-[#94A3B8] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
