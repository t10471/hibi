package com.example.hibi.data

import kotlinx.serialization.Serializable

/**
 * 買い時ステップ情報
 */
@Serializable
data class BuyStep(
    val step: Int,
    val period: String,       // 例: "2026年11月〜12月中旬"
    val notifyDate: String,   // 例: "2026-11-01" (YYYY-MM-DD)
    val ratio: String,        // 例: "30%"
    val aim: String,          // 例: "年末の節税売りで60ドル前後の底固め"
    val condition: String,    // 例: "数週間連続で60〜62ドルを割り込まない底固めの動きを確認"
    val isNotified: Boolean = false,
    val isDone: Boolean = false, // 買ったかどうかのチェック
    val doneAt: String? = null,  // 実際に購入済みにした日付 (YYYY-MM-DD)
)

@Serializable
data class ScoreBreakdown(
    val price: Int? = null,
    val timing: Int? = null,
    val technical: Int? = null,
    val event: Int? = null,
    val fundamental: Int? = null,
) {
    val computedTotal: Int
        get() = (price ?: 0) + (timing ?: 0) + (technical ?: 0) + (event ?: 0) + (fundamental ?: 0)
}

/**
 * 投資シナリオ全体
 */
@Serializable
data class SimpleGates(
    val premise: String? = null,
    val event: String? = null,
    val knife: String? = null,
)

@Serializable
data class TechnicalSignal(
    val name: String = "",
    val kind: String = "NEUTRAL",
    val category: String = "",
)

@Serializable
data class RealtimeAnalysisEntry(
    val id: String = "",
    val analyzedAt: String = "",
    val analyzedAtLabel: String = "",
    val requestedAt: String = "",
    val verdict: String = "WAIT",
    val oneLiner: String = "",
    val currentPrice: String = "",
    val targetBuyUpper: String? = null,
    val priceDiffPct: Double? = null,
    val priceZone: String? = null,
    val gates: SimpleGates? = null,
    val gateBlocked: Boolean = false,
    val gateReasons: List<String> = emptyList(),
    val entryTier: String? = null,
    val fearBypass: Boolean = false,
    val fearBypassReason: String? = null,
    val technicalSignals: List<TechnicalSignal> = emptyList(),
    val actionSuggestion: String? = null,
    val scheduleEarly: Boolean = false,
    val nextStepNotifyDate: String? = null,
    val recentBuyCooldown: Boolean = false,
    val lastBuyDate: String? = null,
    val daysSinceLastBuy: Int? = null,
    val model: String = "",
)

@Serializable
data class StockTrade(
    val id: String = "",
    val tradeDate: String = "",
    val symbol: String = "",
    val market: String = "",
    val name: String = "",
    val side: String = "BUY",
    val quantity: Double = 0.0,
    val unitPrice: Double = 0.0,
    val currency: String = "USD",
    val totalAmount: Double? = null,
    val fee: Double? = null,
    val fxRate: Double? = null,
    val totalAmountJpy: Double? = null,
    val broker: String = "",
    val note: String = "",
    val createdAt: String = "",
)

@Serializable
data class StockScenario(
    val id: String,
    val symbol: String,              // 例: "NFLX", "7203"
    val market: String = "NASDAQ",   // 例: "NASDAQ", "TYO", "NYSE"
    val name: String,                // 例: "Netflix", "トヨタ自動車"
    val status: String = "",         // WATCH / HOLDING / ARCHIVED
    val holdingQuantity: String = "", // 保有数量 (例: 10株)
    val averageCost: String = "",     // 平均取得単価 (例: $280)
    val holdingNote: String = "",    // 保有状況・取得単価・メモ
    val targetHorizon: String,       // 例: "85〜100ドル（2〜3年中長期）"
    val targetPrice: String = "",    // 例: "$550〜$600 (+30% / 2〜3年)"
    val growthScenario: String = "", // 2〜3年の具体的な成長シナリオ
    val summary: String,             // 概要
    val geminiShareUrl: String? = null, // 当時のGemini会話共有URL
    val steps: List<BuyStep> = emptyList(),
    val fullText: String = "",       // 壁打ち全文
    val latestVerdict: String? = null,
    val latestVerdictReason: String? = null,
    val latestPrice: String? = null,
    val latestGates: SimpleGates? = null,
    val latestPriceZone: String? = null,
    val latestPriceDiffPct: Double? = null,
    val latestTargetBuyUpper: String? = null,
    val latestTechnicalSignals: List<TechnicalSignal> = emptyList(),
    val latestActionSuggestion: String? = null,
    val latestScheduleEarly: Boolean = false,
    val latestNextStepNotifyDate: String? = null,
    val latestRecentBuyCooldown: Boolean = false,
    val latestLastBuyDate: String? = null,
    val latestDaysSinceLastBuy: Int? = null,
    val latestScore: Int? = null,
    val latestScoreBreakdown: ScoreBreakdown? = null,
    val latestGateBlocked: Boolean = false,
    val latestGateReasons: List<String> = emptyList(),
    val latestEntryTier: String? = null,
    val latestFearBypass: Boolean = false,
    val latestFearBypassReason: String? = null,
    val latestCheckedAt: String? = null,
    val realtimeAnalyses: List<RealtimeAnalysisEntry> = emptyList(),
    val createdAt: String = "",
) {
    /** Google Finance の該当銘柄ページへの直リンク */
    val googleFinanceUrl: String
        get() = "https://www.google.com/finance/quote/$symbol:$market"

    val effectiveStatus: String
        get() {
            val normalized = status.uppercase()
            if (normalized == "ARCHIVED") return "ARCHIVED"
            if (normalized == "HOLDING" || steps.any { it.isDone }) return "HOLDING"
            return "WATCH"
        }

    val isFullBuyOpportunity: Boolean
        get() {
            if (effectiveStatus == "ARCHIVED") return false
            val gateReasons = detectGateReasons(
                latestScoreBreakdown,
                latestGateBlocked,
                latestGateReasons,
                latestFearBypass,
            )
            if (gateReasons.isNotEmpty()) return false
            if (latestScore != null) return latestScore >= 70
            if (latestEntryTier == "FULL") return true
            val v = latestVerdict?.uppercase().orEmpty()
            return v == "BUY" || v == "ADD" || v == "GO"
        }

    val isBuyOpportunity: Boolean
        get() {
            if (effectiveStatus == "ARCHIVED") return false
            val gateReasons = detectGateReasons(
                latestScoreBreakdown,
                latestGateBlocked,
                latestGateReasons,
                latestFearBypass,
            )
            if (gateReasons.isNotEmpty()) return false
            val v = latestVerdict?.uppercase().orEmpty()
            if (v == "BUY" || v == "ADD" || v == "GO") return true
            return (latestScore ?: -1) >= 60
        }
}

@Serializable
data class StockReportVerdict(
    val symbol: String = "",
    val status: String = "",
    val verdict: String = "WAIT",
    val currentPrice: String = "",
    val oneLiner: String = "",
    val gates: SimpleGates? = null,
    val priceZone: String? = null,
    val priceDiffPct: Double? = null,
    val targetBuyUpper: String? = null,
    val technicalSignals: List<TechnicalSignal> = emptyList(),
    val actionSuggestion: String? = null,
    val scheduleEarly: Boolean = false,
    val nextStepNotifyDate: String? = null,
    val recentBuyCooldown: Boolean = false,
    val lastBuyDate: String? = null,
    val daysSinceLastBuy: Int? = null,
    val score: Int? = null,
    val scoreBreakdown: ScoreBreakdown? = null,
    val gateBlocked: Boolean = false,
    val gateReasons: List<String> = emptyList(),
    val entryTier: String? = null,
    val fearBypass: Boolean = false,
    val fearBypassReason: String? = null,
)

fun isFearBypassEffective(
    breakdown: ScoreBreakdown?,
    fearBypass: Boolean = false,
): Boolean {
    if (!fearBypass || breakdown == null) return false
    val fundOk = (breakdown.fundamental ?: -1) >= 16
    val priceOk = (breakdown.price ?: -1) >= 24
    val eventOk = (breakdown.event ?: 15) > 5
    val techLow = breakdown.technical != null && breakdown.technical <= 9
    return fundOk && priceOk && eventOk && techLow
}

fun detectGateReasons(
    breakdown: ScoreBreakdown?,
    explicitBlocked: Boolean = false,
    explicitReasons: List<String> = emptyList(),
    fearBypass: Boolean = false,
): List<String> {
    if (explicitReasons.isNotEmpty()) return explicitReasons
    val reasons = mutableListOf<String>()
    if (breakdown != null) {
        breakdown.fundamental?.takeIf { it <= 10 }?.let { reasons.add("前提崩壊 (前提 $it/20)") }
        breakdown.event?.takeIf { it <= 5 }?.let { reasons.add("重要イベント直前 (イベント $it/15)") }
        if (!isFearBypassEffective(breakdown, fearBypass)) {
            breakdown.technical?.takeIf { it <= 9 }?.let { reasons.add("下げ止まり未確認 (チャート $it/20)") }
        }
    }
    if (reasons.isEmpty() && explicitBlocked) {
        reasons.add("ゲート条件に該当")
    }
    return reasons
}

private val CURRENT_PRICE_REGEX = Regex(
    "現在(?:値|株価)?[:：]?\\s*([¥$]?[0-9,]+(?:\\.[0-9]+)?\\s*(?:円|ドル|USD)?(?:\\s*\\([+-]?[0-9.]+%\\))?)",
)

fun extractCurrentPrice(explicitPrice: String?, oneLiner: String?): String {
    val cleaned = explicitPrice?.trim().orEmpty()
    if (cleaned.isNotEmpty()) return cleaned
    val match = CURRENT_PRICE_REGEX.find(oneLiner.orEmpty())
    return match?.groupValues?.getOrNull(1)?.trim().orEmpty()
}

@Serializable
data class NewWatchCandidate(
    val symbol: String = "",
    val market: String = "NASDAQ",
    val name: String = "",
    val targetHorizon: String = "",
    val targetPrice: String = "",
    val growthScenario: String = "",
    val reason: String = "",
    val steps: List<BuyStep> = emptyList(),
)

/**
 * GitHub Actions パイプラインが生成した AI 分析レポート
 */
@Serializable
data class StockReport(
    val id: String,
    val type: String = "daily_market", // daily_action / weekly_screener / daily_market / daily_gatekeeper
    val date: String = "",
    val title: String = "",
    val content: String = "",
    val verdicts: List<StockReportVerdict> = emptyList(),
    val newWatchCandidates: List<NewWatchCandidate> = emptyList(),
    val goCount: Int = 0,
    val model: String = "",
    val createdAt: String = "",
    val updatedAt: String = "",
)

/**
 * 株に関する知識・チャート図解メモ
 */
@Serializable
data class StockKnowledge(
    val id: String,
    val title: String,
    val category: String = "チャート・テクニカル",
    val tags: List<String> = emptyList(),
    val content: String = "",
    val images: List<String> = emptyList(), // Base64 Data URLs
    val isPinned: Boolean = false,
    val createdAt: String = "",
    val updatedAt: String = "",
)

/**
 * GitHub Actions 定期分析の稼働/停止・月額上限設定 (stock_settings/automation)
 */
@Serializable
data class StockAutomationSettings(
    val enabled: Boolean = true,
    val monthlyBudgetJpy: Long = 1000L,
    val updatedAt: String = "",
)

@Serializable
data class StockChannelBrief(
    val id: String = "",
    val videoId: String = "",
    val channelName: String = "",
    val title: String = "",
    val url: String = "",
    val published: String = "",
    val updatedAt: String = "",
    val sourceKind: String = "",
    val transcriptChars: Int = 0,
    val marketMood: String = "",
    val summary: String = "",
    val positiveThemesOrStocks: List<String> = emptyList(),
    val cautionOrAvoidStocks: List<String> = emptyList(),
)
