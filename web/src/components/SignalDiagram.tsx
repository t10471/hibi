export type SignalDiagramId =
  | 'gc'
  | 'dc'
  | 'perfect_order'
  | 'akasanpei'
  | 'kurosanpei'
  | 'akenomyojo'
  | 'yoinomyojo'
  | 'sanku'
  | 'tsutsumi'
  | 'harami'
  | 'pinbar'
  | 'bb_reenter'
  | 'bb_overheat'
  | 'bb_squeeze'
  | 'macd_cross'
  | 'vcp'
  | 'double_bottom'
  | 'obv_div'
  | 'fibo';

const BULL = '#10b981';
const BEAR = '#ef4444';
const BLUE = '#3b82f6';
const AMBER = '#f59e0b';
const SLATE = '#94a3b8';

function Candle({
  x,
  openY,
  closeY,
  highY,
  lowY,
  bull,
  w = 10,
}: {
  x: number;
  openY: number;
  closeY: number;
  highY: number;
  lowY: number;
  bull: boolean;
  w?: number;
}) {
  const color = bull ? BULL : BEAR;
  const top = Math.min(openY, closeY);
  const h = Math.max(Math.abs(closeY - openY), 2.5);
  return (
    <g>
      <line x1={x} y1={highY} x2={x} y2={lowY} stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <rect x={x - w / 2} y={top} width={w} height={h} rx={1.2} fill={color} />
    </g>
  );
}

export function SignalDiagram({ id }: { id: SignalDiagramId }) {
  return (
    <svg
      viewBox="0 0 116 66"
      width={116}
      height={66}
      style={{
        flexShrink: 0,
        borderRadius: 6,
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        display: 'block',
      }}
      aria-hidden="true"
    >
      {/* Subtle horizontal grid */}
      <line x1={6} y1={18} x2={110} y2={18} stroke="#f1f5f9" strokeWidth={1} />
      <line x1={6} y1={34} x2={110} y2={34} stroke="#f1f5f9" strokeWidth={1} />
      <line x1={6} y1={50} x2={110} y2={50} stroke="#f1f5f9" strokeWidth={1} />

      {id === 'gc' && (
        <g>
          <path d="M 10 30 Q 55 34 106 38" fill="none" stroke={AMBER} strokeWidth={2} />
          <path d="M 10 52 Q 48 48 64 35 T 106 14" fill="none" stroke={BULL} strokeWidth={2.4} />
          <circle cx={63} cy={35} r={5} fill="none" stroke={BULL} strokeWidth={1.8} />
          <text x={70} y={24} fontSize={8} fontWeight="bold" fill={BULL}>GC</text>
        </g>
      )}

      {id === 'dc' && (
        <g>
          <path d="M 10 36 Q 55 32 106 28" fill="none" stroke={AMBER} strokeWidth={2} />
          <path d="M 10 14 Q 48 18 64 31 T 106 54" fill="none" stroke={BEAR} strokeWidth={2.4} />
          <circle cx={63} cy={31} r={5} fill="none" stroke={BEAR} strokeWidth={1.8} />
          <text x={70} y={48} fontSize={8} fontWeight="bold" fill={BEAR}>DC</text>
        </g>
      )}

      {id === 'perfect_order' && (
        <g>
          <path d="M 10 42 Q 55 26 106 10" fill="none" stroke={BULL} strokeWidth={2.2} />
          <path d="M 10 50 Q 55 36 106 20" fill="none" stroke={BLUE} strokeWidth={2} />
          <path d="M 10 58 Q 55 46 106 32" fill="none" stroke={AMBER} strokeWidth={2} />
          <text x={78} y={56} fontSize={7} fill="#64748b">短＞中＞長</text>
        </g>
      )}

      {id === 'akasanpei' && (
        <g>
          <Candle x={32} openY={52} closeY={38} highY={35} lowY={56} bull={true} w={12} />
          <Candle x={58} openY={42} closeY={26} highY={23} lowY={46} bull={true} w={12} />
          <Candle x={84} openY={30} closeY={14} highY={11} lowY={34} bull={true} w={12} />
        </g>
      )}

      {id === 'kurosanpei' && (
        <g>
          <Candle x={32} openY={14} closeY={28} highY={10} lowY={32} bull={false} w={12} />
          <Candle x={58} openY={24} closeY={40} highY={20} lowY={44} bull={false} w={12} />
          <Candle x={84} openY={36} closeY={52} highY={32} lowY={56} bull={false} w={12} />
        </g>
      )}

      {id === 'akenomyojo' && (
        <g>
          <Candle x={30} openY={14} closeY={40} highY={11} lowY={43} bull={false} w={12} />
          <Candle x={58} openY={48} closeY={52} highY={44} lowY={56} bull={true} w={8} />
          <Candle x={86} openY={42} closeY={16} highY={12} lowY={45} bull={true} w={12} />
        </g>
      )}

      {id === 'yoinomyojo' && (
        <g>
          <Candle x={30} openY={52} closeY={26} highY={22} lowY={55} bull={true} w={12} />
          <Candle x={58} openY={14} closeY={18} highY={10} lowY={22} bull={false} w={8} />
          <Candle x={86} openY={24} closeY={50} highY={21} lowY={54} bull={false} w={12} />
        </g>
      )}

      {id === 'sanku' && (
        <g>
          <Candle x={22} openY={10} closeY={18} highY={8} lowY={19} bull={false} w={10} />
          <line x1={16} y1={21} x2={100} y2={21} stroke={SLATE} strokeWidth={0.8} strokeDasharray="2 2" />
          <Candle x={46} openY={23} closeY={31} highY={22} lowY={32} bull={false} w={10} />
          <line x1={16} y1={34} x2={100} y2={34} stroke={SLATE} strokeWidth={0.8} strokeDasharray="2 2" />
          <Candle x={70} openY={36} closeY={44} highY={35} lowY={45} bull={false} w={10} />
          <line x1={16} y1={47} x2={100} y2={47} stroke={SLATE} strokeWidth={0.8} strokeDasharray="2 2" />
          <Candle x={94} openY={49} closeY={57} highY={48} lowY={59} bull={false} w={10} />
        </g>
      )}

      {id === 'tsutsumi' && (
        <g>
          <Candle x={42} openY={28} closeY={42} highY={25} lowY={45} bull={false} w={11} />
          <Candle x={72} openY={47} closeY={18} highY={14} lowY={51} bull={true} w={14} />
        </g>
      )}

      {id === 'harami' && (
        <g>
          <Candle x={42} openY={14} closeY={50} highY={10} lowY={54} bull={false} w={14} />
          <Candle x={72} openY={38} closeY={28} highY={25} lowY={42} bull={true} w={9} />
        </g>
      )}

      {id === 'pinbar' && (
        <g>
          <Candle x={34} openY={22} closeY={16} highY={14} lowY={54} bull={true} w={11} />
          <text x={18} y={62} fontSize={7.5} fontWeight="bold" fill={BULL}>下ヒゲ</text>
          <line x1={58} y1={10} x2={58} y2={58} stroke="#e2e8f0" strokeWidth={1} strokeDasharray="2 2" />
          <Candle x={82} openY={44} closeY={50} highY={12} lowY={53} bull={false} w={11} />
          <text x={66} y={62} fontSize={7.5} fontWeight="bold" fill={BEAR}>上ヒゲ</text>
        </g>
      )}

      {id === 'bb_reenter' && (
        <g>
          <path d="M 10 18 Q 55 16 106 18 L 106 46 Q 55 48 10 46 Z" fill="#eff6ff" />
          <path d="M 10 18 Q 55 16 106 18" fill="none" stroke={BLUE} strokeWidth={1.2} strokeDasharray="3 2" />
          <path d="M 10 46 Q 55 48 106 46" fill="none" stroke={BLUE} strokeWidth={1.6} />
          <path d="M 14 28 L 36 38 L 56 56 L 76 54 L 96 40" fill="none" stroke={BULL} strokeWidth={2.2} />
          <circle cx={88} cy={46} r={3.5} fill={BULL} />
        </g>
      )}

      {id === 'bb_overheat' && (
        <g>
          <path d="M 10 22 Q 55 20 106 22 L 106 50 Q 55 52 10 50 Z" fill="#fef2f2" />
          <path d="M 10 22 Q 55 20 106 22" fill="none" stroke={BEAR} strokeWidth={1.6} />
          <path d="M 10 50 Q 55 52 106 50" fill="none" stroke={SLATE} strokeWidth={1.2} strokeDasharray="3 2" />
          <path d="M 14 44 L 40 38 L 64 28 L 84 14 L 100 10" fill="none" stroke={BEAR} strokeWidth={2.2} />
          <circle cx={84} cy={14} r={3.5} fill={BEAR} />
        </g>
      )}

      {id === 'bb_squeeze' && (
        <g>
          <path d="M 10 10 Q 55 24 106 28 L 106 38 Q 55 42 10 56 Z" fill="#eff6ff" />
          <path d="M 10 10 Q 55 24 106 28" fill="none" stroke={BLUE} strokeWidth={1.6} />
          <path d="M 10 56 Q 55 42 106 38" fill="none" stroke={BLUE} strokeWidth={1.6} />
          <path d="M 12 34 L 30 22 L 46 42 L 66 28 L 84 35 L 102 33" fill="none" stroke="#334155" strokeWidth={1.6} />
        </g>
      )}

      {id === 'macd_cross' && (
        <g>
          <line x1={8} y1={36} x2={108} y2={36} stroke={SLATE} strokeWidth={1} />
          {[14, 24, 34, 44, 54].map((x, idx) => (
            <rect key={x} x={x} y={36} width={5} height={14 - idx * 2.5} fill="#fca5a5" />
          ))}
          {[68, 78, 88, 98].map((x, idx) => (
            <rect key={x} x={x} y={36 - (4 + idx * 3.5)} width={5} height={4 + idx * 3.5} fill="#6ee7b7" />
          ))}
          <path d="M 12 48 Q 52 44 104 22" fill="none" stroke={AMBER} strokeWidth={1.6} />
          <path d="M 12 52 Q 46 48 64 34 T 104 14" fill="none" stroke={BLUE} strokeWidth={2} />
          <circle cx={63} cy={35} r={3.5} fill={BULL} />
        </g>
      )}

      {id === 'vcp' && (
        <g>
          <path d="M 10 14 L 26 42 L 42 18 L 56 34 L 70 20 L 82 28 L 94 22 L 106 12" fill="none" stroke={BLUE} strokeWidth={2} />
          {[18, 32, 46, 60, 74, 88].map((x, idx) => (
            <rect key={x} x={x} y={62 - (16 - idx * 2.3)} width={6} height={16 - idx * 2.3} fill={SLATE} rx={1} />
          ))}
          <rect x={100} y={46} width={6} height={16} fill={BULL} rx={1} />
        </g>
      )}

      {id === 'double_bottom' && (
        <g>
          <line x1={12} y1={28} x2={104} y2={28} stroke={AMBER} strokeWidth={1.2} strokeDasharray="3 2" />
          <path d="M 12 18 L 32 52 L 56 28 L 78 52 L 104 14" fill="none" stroke={BULL} strokeWidth={2.3} />
          <circle cx={32} cy={52} r={2.8} fill={BULL} />
          <circle cx={78} cy={52} r={2.8} fill={BULL} />
        </g>
      )}

      {id === 'obv_div' && (
        <g>
          <path d="M 12 16 L 38 26 L 62 20 L 98 30" fill="none" stroke={BEAR} strokeWidth={1.8} />
          <text x={8} y={13} fontSize={7} fill={BEAR}>株価↘</text>
          <line x1={8} y1={35} x2={108} y2={35} stroke="#e2e8f0" strokeWidth={1} strokeDasharray="2 2" />
          <path d="M 12 56 L 38 48 L 62 52 L 98 40" fill="none" stroke={BULL} strokeWidth={2} />
          <text x={8} y={62} fontSize={7} fill={BULL}>OBV↗</text>
        </g>
      )}

      {id === 'fibo' && (
        <g>
          <line x1={12} y1={26} x2={106} y2={26} stroke={BLUE} strokeWidth={1} strokeDasharray="2 2" />
          <line x1={12} y1={35} x2={106} y2={35} stroke={AMBER} strokeWidth={1.2} strokeDasharray="2 2" />
          <line x1={12} y1={44} x2={106} y2={44} stroke={BULL} strokeWidth={1} strokeDasharray="2 2" />
          <path d="M 14 54 L 54 12 L 82 35 L 102 22" fill="none" stroke="#334155" strokeWidth={2} />
          <circle cx={82} cy={35} r={3.5} fill={AMBER} />
          <text x={86} y={24} fontSize={6.5} fill={BLUE}>38.2%</text>
          <text x={86} y={34} fontSize={6.5} fill={AMBER}>50.0%</text>
          <text x={86} y={43} fontSize={6.5} fill={BULL}>61.8%</text>
        </g>
      )}
    </svg>
  );
}
