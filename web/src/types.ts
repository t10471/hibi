export interface BuyStep {
  step: number;
  period: string;       // 例: "2026年11月〜12月中旬"
  notifyDate: string;   // 例: "2026-11-01" (YYYY-MM-DD)
  ratio: string;        // 例: "30%"
  aim: string;          // 例: "年末の節税売りで60ドル前後の底固め"
  condition: string;    // 例: "数週間連続で60〜62ドルを割り込まない底固めの動きを確認"
  isNotified?: boolean;
  isDone?: boolean;
  doneAt?: string;      // 実際に購入済みにした日付 (YYYY-MM-DD)
}

export type ScenarioStatus = 'WATCH' | 'HOLDING' | 'ARCHIVED';

export type ActionVerdict =
  | 'BUY'
  | 'ADD'
  | 'HOLD'
  | 'TRIM'
  | 'SELL'
  | 'WATCH'
  | 'DROP'
  | 'GO'
  | 'WAIT'
  | 'ABORT';

export interface ScoreBreakdown {
  price?: number;       // 価格水準・押し目度 (0-30) [legacy]
  timing?: number;      // 時期・分割適性 (0-15) [legacy]
  technical?: number;   // 下げ止まり・チャート (0-20) [legacy]
  event?: number;       // イベント安全度 (0-15) [legacy]
  fundamental?: number; // 業績・投資前提 (0-20) [legacy]
}

export type GateState = 'OK' | 'NG';
export type PriceZone = 'IN_ZONE' | 'NEAR_ZONE' | 'ABOVE_ZONE';

export interface SimpleGates {
  premise?: GateState;
  event?: GateState;
  knife?: GateState;
}

export interface TechnicalSignal {
  name: string;
  kind: 'BULL' | 'BEAR' | 'NEUTRAL';
  category?: string;
}

export interface RealtimeAnalysisEntry {
  id?: string;
  analyzedAt?: string;
  analyzedAtLabel?: string;
  requestedAt?: string;
  verdict: ActionVerdict;
  oneLiner: string;
  currentPrice?: string;
  targetBuyUpper?: string;
  priceDiffPct?: number;
  priceZone?: PriceZone;
  gates?: SimpleGates;
  gateBlocked?: boolean;
  gateReasons?: string[];
  entryTier?: 'FULL' | 'TRIAL' | 'WAIT' | 'BLOCKED';
  fearBypass?: boolean;
  fearBypassReason?: string;
  technicalSignals?: TechnicalSignal[];
  actionSuggestion?: string;
  scheduleEarly?: boolean;
  nextStepNotifyDate?: string;
  recentBuyCooldown?: boolean;
  lastBuyDate?: string;
  daysSinceLastBuy?: number | null;
  model?: string;
}

export interface StockScenario {
  id?: string;
  symbol: string;         // 例: "NFLX", "7203"
  market: string;         // 例: "NASDAQ", "TYO"
  name: string;           // 例: "Netflix"
  status?: ScenarioStatus; // 注目中 / 保有中 / 見送り
  holdingQuantity?: string; // 保有数量（例: 10株 / 1口）
  averageCost?: string;     // 平均取得単価（例: $280 / ¥3,500）
  holdingNote?: string;     // 保有状況・取得単価メモなど
  targetHorizon: string;  // 例: "85〜100ドル（2〜3年中長期）"
  targetPrice?: string;   // 例: "$540〜$600 (+30% / 2〜3年)"
  growthScenario?: string; // 2〜3年の具体的な成長シナリオ
  summary: string;        // 概要
  geminiShareUrl?: string; // Geminiの会話共有リンク
  steps: BuyStep[];
  fullText: string;       // 壁打ち全文
  latestVerdict?: ActionVerdict;
  latestVerdictReason?: string;
  latestPrice?: string;
  latestGates?: SimpleGates;
  latestPriceZone?: PriceZone;
  latestPriceDiffPct?: number;
  latestTargetBuyUpper?: string;
  latestTechnicalSignals?: TechnicalSignal[];
  latestActionSuggestion?: string;
  latestScheduleEarly?: boolean;
  latestNextStepNotifyDate?: string;
  latestRecentBuyCooldown?: boolean;
  latestLastBuyDate?: string;
  latestDaysSinceLastBuy?: number | null;
  latestScore?: number | null;
  latestScoreBreakdown?: ScoreBreakdown | null;
  latestGateBlocked?: boolean;
  latestGateReasons?: string[];
  latestEntryTier?: 'FULL' | 'TRIAL' | 'WAIT' | 'BLOCKED';
  latestFearBypass?: boolean;
  latestFearBypassReason?: string;
  latestCheckedAt?: string;
  realtimeAnalyses?: RealtimeAnalysisEntry[];
  createdAt?: string;
}

export interface StockReportVerdict {
  symbol: string;
  status?: ScenarioStatus;
  verdict: ActionVerdict;
  currentPrice?: string;
  oneLiner: string;
  gates?: SimpleGates;
  priceZone?: PriceZone;
  priceDiffPct?: number;
  targetBuyUpper?: string;
  technicalSignals?: TechnicalSignal[];
  actionSuggestion?: string;
  scheduleEarly?: boolean;
  nextStepNotifyDate?: string;
  recentBuyCooldown?: boolean;
  lastBuyDate?: string;
  daysSinceLastBuy?: number | null;
  score?: number;
  scoreBreakdown?: ScoreBreakdown;
  gateBlocked?: boolean;
  gateReasons?: string[];
  entryTier?: 'FULL' | 'TRIAL' | 'WAIT' | 'BLOCKED';
  fearBypass?: boolean;
  fearBypassReason?: string;
  targetPrice?: string;
  growthScenario?: string;
}

export interface NewWatchCandidate {
  symbol: string;
  market: string;
  name: string;
  targetHorizon: string;
  targetPrice?: string;
  growthScenario?: string;
  reason: string;
  steps?: BuyStep[];
}

export interface StockReport {
  id?: string;
  type: 'daily_market' | 'daily_action' | 'daily_gatekeeper' | 'weekly_screener' | 'weekly_review';
  date: string;
  title: string;
  content: string;
  verdicts?: StockReportVerdict[];
  newWatchCandidates?: NewWatchCandidate[];
  goCount?: number;
  sellCount?: number;
  trimCount?: number;
  scenarioCount?: number;
  model?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface StockTrade {
  id?: string;
  tradeDate: string;      // 約定日 "YYYY-MM-DD"
  symbol: string;         // 例: "VRT", "8766"
  market?: string;        // 例: "NYSE", "TYO"
  name?: string;          // 銘柄名
  side?: 'BUY' | 'SELL';  // デフォルト 'BUY'
  quantity: number;       // 約定数量
  unitPrice: number;      // 約定単価
  currency: 'USD' | 'JPY';
  totalAmount?: number;   // 約定金額 (未設定時は quantity * unitPrice)
  fee?: number;           // 手数料・税合計（通貨単位は currency に準拠）
  fxRate?: number;        // 適用為替レート（例: 161.92 円/USD）
  totalAmountJpy?: number; // 円換算受渡金額（例: 212829）
  broker?: string;        // 証券会社メモ (任意)
  note?: string;          // 任意メモ
  createdAt?: string;
}

export interface StockChannelBrief {
  id?: string;
  videoId: string;
  channelName?: string;
  title: string;
  url?: string;
  published?: string;
  updatedAt?: string;
  sourceKind?: string;
  transcriptChars?: number;
  marketMood?: string;
  summary?: string;
  positiveThemesOrStocks?: string[];
  cautionOrAvoidStocks?: string[];
  neutralMentions?: string[];
  mentionedSymbols?: string[];
}

// 筋トレメニュー・種目
export interface WorkoutExercise {
  id: string;
  name: string;          // 例: "ベンチプレス"
  targetMuscle: string;  // 例: "胸"
  targetSets: number;    // 例: 3
  targetReps: string;    // 例: "8-10" または "10"
  targetWeight: number;  // 例: 60.0 (kg)
  restSeconds: number;   // 例: 90 (秒)
  notes?: string;        // 例: "フォーム重視、肩甲骨寄せる"
}

export interface WorkoutMenu {
  id?: string;
  title: string;         // 例: "胸・三頭の日 (Day A)"
  targetMuscle: string;  // 例: "胸・肩・三頭"
  dayOfWeek?: string;    // 例: "火", "水", "木", "土", "日"
  dayOrder?: number;
  exercises: WorkoutExercise[];
  sourceUrl?: string;    // スプレッドシートURL (あれば)
  createdAt?: string;
  updatedAt?: string;
}

// 筋トレ実績セット
export interface WorkoutSetResult {
  setNum: number;
  weight: number;        // kg
  reps: number;          // 回数
  rpe?: number;          // 疲労度 (1〜10)
  isCompleted: boolean;
}

// 筋トレ実績種目
export interface ExerciseLogItem {
  exerciseName: string;
  targetMuscle: string;
  targetWeight: number;
  targetReps: string;
  targetSets: number;
  sets: WorkoutSetResult[];
  notes?: string;
}

// 筋トレ実施ログ
export interface WorkoutLog {
  id?: string;
  menuId?: string;
  menuTitle: string;
  date: string;          // YYYY-MM-DD
  exercises: ExerciseLogItem[];
  durationMinutes?: number;
  caloriesBurned?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  userNotes?: string;
  geminiFeedback?: string;
  createdAt?: string;
}

// くすり (服薬管理)
export interface Medication {
  id: string;
  name: string;
  hour: number;        // 0-23
  minute: number;      // 0-59
  takenDates: string[]; // YYYY-MM-DD
  createdAt?: string;
  updatedAt?: string;
}

// きろく (やったこと・経過日数記録)
export interface TrackedEvent {
  id: string;
  name: string;
  dates: string[];     // YYYY-MM-DD (新しい順)
  lastDoneDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// 株ナレッジ・図解メモ
export interface StockKnowledge {
  id?: string;
  title: string;
  category: string;
  tags: string[];
  content: string;
  images: string[];    // Base64 Data URLs
  isPinned?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

// 筋トレYouTube動画要約
export interface WorkoutVideoBrief {
  videoId: string;
  channelId: string;
  channelName: string;
  channelHandle?: string;
  title: string;
  url: string;
  published: string;
  category?: string;
  summary: string;
  keyTakeaways: string[];
  targetMusclesOrTopics: string[];
  cautions: string[];
  updatedAt?: string;
}
