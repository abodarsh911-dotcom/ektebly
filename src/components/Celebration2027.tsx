import { useEffect, useRef, useState } from 'react';
import { Sparkles, X, GraduationCap, PartyPopper } from 'lucide-react';

export function Celebration2027() {
  const [isOpen, setIsOpen] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const particlesRef = useRef<any[]>([]);

  // Show once per device
  useEffect(() => {
    const hasCelebrated = localStorage.getItem('celebrated_2027');
    if (!hasCelebrated) {
      setIsOpen(true);
      localStorage.setItem('celebrated_2027', 'true');
    }
  }, []);

  // Trigger confetti when open
  useEffect(() => {
    if (!isOpen) {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const colors = ['#2DD4BF', '#F59E0B', '#EF4444', '#3B82F6', '#EC4899', '#10B981', '#FCD34D'];
    particlesRef.current = Array.from({ length: 120 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * -canvas.height,
      r: Math.random() * 5 + 3,
      d: Math.random() * canvas.height,
      color: colors[Math.floor(Math.random() * colors.length)],
      tilt: Math.random() * 10 - 5,
      tiltAngleIncremental: Math.random() * 0.07 + 0.02,
      tiltAngle: 0,
      vx: Math.random() * 2 - 1,
      vy: Math.random() * 3 + 2,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      particlesRef.current.forEach((p) => {
        p.tiltAngle += p.tiltAngleIncremental;
        p.y += p.vy;
        p.x += p.vx + Math.sin(p.tiltAngle) * 0.5;
        p.tilt = Math.sin(p.tiltAngle - p.r / 2) * 5;

        ctx.beginPath();
        ctx.lineWidth = p.r;
        ctx.strokeStyle = p.color;
        ctx.moveTo(p.x + p.tilt + p.r / 2, p.y);
        ctx.lineTo(p.x + p.tilt, p.y + p.tilt + p.r / 2);
        ctx.stroke();

        if (p.y > canvas.height) {
          p.x = Math.random() * canvas.width;
          p.y = -20;
          p.vy = Math.random() * 3 + 2;
        }
      });

      animationFrameRef.current = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
    };
  }, [isOpen]);

  const burstConfetti = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const colors = ['#2DD4BF', '#F59E0B', '#EF4444', '#3B82F6', '#EC4899', '#10B981', '#FCD34D'];

    const extra = Array.from({ length: 80 }, () => ({
      x: canvas.width / 2,
      y: canvas.height * 0.6,
      r: Math.random() * 5 + 3,
      color: colors[Math.floor(Math.random() * colors.length)],
      tilt: Math.random() * 10 - 5,
      tiltAngleIncremental: Math.random() * 0.1 + 0.03,
      tiltAngle: 0,
      vx: (Math.random() - 0.5) * 14,
      vy: -(Math.random() * 8 + 6),
    }));

    particlesRef.current = [...particlesRef.current, ...extra];
  };

  if (!isOpen) {
    return (
      <button
        onClick={() => {
          setIsOpen(true);
          setTimeout(burstConfetti, 300);
        }}
        className="fixed bottom-24 right-4 md:bottom-20 md:right-6 z-50 flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-teal-500 text-[#0B0F17] hover:scale-105 active:scale-95 text-xs font-black rounded-full shadow-lg transition-all cursor-pointer border border-white/20 animate-bounce"
        title="احتفل بـ 2027 🎉"
      >
        <Sparkles className="w-3.5 h-3.5 animate-pulse" />
        <span>2027 🎉</span>
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0F17]/85 backdrop-blur-md">
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none z-0" />

      <div className="relative w-full max-w-md bg-[#111726]/95 border border-[#2DD4BF]/30 rounded-2xl p-6 sm:p-8 text-center shadow-[0_20px_50px_rgba(45,212,191,0.25)] overflow-hidden z-10 animate-in fade-in zoom-in duration-300">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-40 h-1 bg-gradient-to-r from-transparent via-[#2DD4BF] to-transparent" />

        <button
          onClick={() => setIsOpen(false)}
          className="absolute top-4 left-4 p-1.5 text-[#94A3B8] hover:text-white hover:bg-white/5 rounded-lg transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mx-auto w-16 h-16 bg-gradient-to-tr from-[#2DD4BF]/20 to-[#F59E0B]/20 border border-[#2DD4BF]/40 rounded-full flex items-center justify-center mb-4 relative">
          <GraduationCap className="w-8 h-8 text-[#2DD4BF] animate-pulse" />
          <PartyPopper className="w-4 h-4 text-amber-400 absolute -top-1 -right-1 animate-bounce" />
          <Sparkles className="w-4 h-4 text-teal-300 absolute -bottom-1 -left-1" />
        </div>

        <div className="space-y-1 mb-4">
          <span className="inline-block px-3 py-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[11px] font-bold rounded-full uppercase tracking-wider animate-pulse">
            احتفالية العام الجديد ✨
          </span>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-[#2DD4BF] via-amber-300 to-[#2DD4BF] py-1">
            سنة سعيدة 2027! 🎉
          </h2>
        </div>

        <p className="text-sm text-[#E2E8F0] leading-relaxed mb-6 font-medium">
          منصة <span className="text-[#2DD4BF] font-extrabold">اكتب لي</span> تتمنى لجميع طلاب البكالوريا المصرية عاماً حافلاً بالتفوق، النجاح، وتحقيق أعلى الدرجات في الأبحاث! 🎓✨
          <br />
          <span className="text-[#94A3B8] text-xs mt-2 block">
            سنة جديدة.. طموحات جديدة، ومعاك خطوة بخطوة حتى تسليم أبحاثك بنجاح 🚀
          </span>
        </p>

        <div className="flex flex-col gap-2">
          <button
            onClick={() => {
              burstConfetti();
              setTimeout(() => setIsOpen(false), 1400);
            }}
            className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-[#2DD4BF] to-[#0D9488] hover:from-[#5EEAD4] hover:to-[#14B8A6] text-[#0B0F17] font-extrabold text-sm rounded-xl shadow-lg shadow-[#2DD4BF]/20 transition cursor-pointer"
          >
            <span>انطلق في 2027 🚀</span>
            <Sparkles className="w-4 h-4 shrink-0" />
          </button>

          <button
            onClick={() => setIsOpen(false)}
            className="text-xs text-[#94A3B8] hover:text-white py-1.5 transition cursor-pointer"
          >
            تصفح المنصة مباشرة
          </button>
        </div>
      </div>
    </div>
  );
}
