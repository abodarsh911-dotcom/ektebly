import { MessageCircle } from 'lucide-react';
import { WHATSAPP_SUPPORT_NUMBER, WHATSAPP_SUPPORT_URL } from '../types';

export function WhatsAppButton() {
  return (
    <a
      href={WHATSAPP_SUPPORT_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`التواصل مع الدعم الفني عبر واتساب ${WHATSAPP_SUPPORT_NUMBER}`}
      className="fixed bottom-20 left-4 md:bottom-6 md:left-6 z-50 inline-flex items-center gap-2 px-4 py-2 md:px-5 md:py-2.5 bg-[#2DD4BF] hover:bg-[#5EEAD4] text-[#0B0F17] border border-white/20 rounded-full shadow-[0_8px_24px_rgba(45,212,191,0.28)] transition-all duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B0F17] focus-visible:ring-[#2DD4BF]"
    >
      <MessageCircle className="w-4 h-4 shrink-0" />
      <span className="text-xs font-bold whitespace-nowrap">الدعم الفني</span>
    </a>
  );
}
