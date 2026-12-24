package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.hibi.data.ScoreBreakdown
import com.example.hibi.data.SimpleGates
import com.example.hibi.data.TechnicalSignal
import com.example.hibi.data.detectGateReasons

private data class ScoreAxisSpec(
    val label: String,
    val max: Int,
    val value: Int?,
    val gateThreshold: Int? = null,
)

internal data class ScoringAxisGuide(
    val label: String,
    val max: Int,
    val question: String,
    val high: String,
    val mid: String,
    val low: String,
)

internal val SCORING_AXIS_GUIDES = listOf(
    ScoringAxisGuide(
        "価格",
        30,
        "目標買値からの乖離はどのくらい？",
        "24〜30点：目標買値以下（0%以下〜下限圏内）",
        "18〜23点：目標買値から +0.1%〜+3.0% 以内",
        "0〜17点：目標買値から +3.0%超（割高・高値追い圏）",
    ),
    ScoringAxisGuide(
        "時期",
        15,
        "予定スケジュール・時間分散は守れている？",
        "12〜15点：予定時期到達かつ前回購入から14日以上経過（第1回は制限なし）",
        "9〜11点：予定の1〜7日前、または前回購入から7〜13日経過",
        "0〜8点：予定の8日以上前のフライング、または前回から7日未満の連続買い",
    ),
    ScoringAxisGuide(
        "チャート",
        20,
        "下げ止まりの定量シグナルが出ている？",
        "15〜20点：5日移動平均線（5DMA）を上抜け＋3営業日以上安値を割らず陽線",
        "10〜14点：5DMA付近のもみ合い、または直近2〜3営業日連続で安値更新なし",
        "0〜9点（🚫 即見送りゲート）：当日〜前日に直近安値を更新中の急落直後",
    ),
    ScoringAxisGuide(
        "イベント",
        15,
        "数日以内に個別決算や売り出しの予定はない？",
        "12〜15点：今後7営業日以内にその企業の決算・大口売り出し等なし",
        "6〜11点：4〜7営業日後に個別予定、または1〜2週先にFOMC・雇用統計等（定例マクロのみで即見送りにしない）",
        "0〜5点（🚫 即見送りゲート）：3営業日以内に個別決算や大口株売り出し（ロックアップ解除等）あり",
    ),
    ScoringAxisGuide(
        "前提",
        20,
        "業績や成長ストーリーは数字で維持できている？",
        "16〜20点：直近決算で売上/EPSが予想以上または前年比成長継続＋ガイダンス維持",
        "11〜15点：業績は概ね想定内だが軽微な懸念（目標株価引き下げ1件等）が混在",
        "0〜10点（🚫 即見送りゲート）：通期ガイダンス下方修正・赤字転落・前提崩壊",
    ),
)

internal val GATE_CONDITION_GUIDES = listOf(
    "前提（0〜10点）" to "通期ガイダンス下方修正・業績悪化などで投資ストーリーが崩壊している（バイパス不可）",
    "イベント（0〜5点）" to "3営業日以内にその企業の決算発表や大口株売り出し（ロックアップ解除等）がある（バイパス不可）",
    "チャート（0〜9点）" to "当日〜前日に直近安値を更新中の急落直後で下げ止まり未確認（※Extreme Fear連れ安バイパス成立時のみ解除可）",
)

internal const val SCORING_SAFETY_CAP_NOTE =
    "上記3つの「即見送りゲート条件」のいずれか1つでも当てはまる場合は、他の点数がどれだけ高くても合計点を上限 59点 に抑え、無条件で見送り（WATCH / HOLD 等）にします。ただし例外として、①市場全体が Extreme Fear（25以下） ②Fearの理由が明確かつ対象企業に無関係な連れ安 ③前提16点以上 ④価格24点以上（目標買値以下）の4条件をすべて満たす場合のみ、チャートゲートを解除して逆張りエントリー（70点以上で本買い可）を許可します。"

@Composable
internal fun ScoringLogicCard(
    onOpenGuide: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = Color(0xFFF8FAFC),
        border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .let { if (onOpenGuide != null) it.clickable { onOpenGuide() } else it }
                .padding(12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "📖 ゲート＋100点スコアの見方（お試し60+ / 本買い70+）",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFF0F172A),
                )
                Text(
                    text = "🚫 ゲートNG（即見送り） ／ 🟢 高い ／ 🟡 ふつう ／ ⚪ 低い",
                    fontSize = 11.sp,
                    color = Color(0xFF475569),
                )
            }
            if (onOpenGuide != null) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFEEF2FF),
                    border = BorderStroke(1.dp, Color(0xFFC7D2FE)),
                ) {
                    Text(
                        text = "見方ガイド →",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF4338CA),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }
    }
}

internal fun computeActionSuggestion(
    verdict: String?,
    gates: SimpleGates?,
    priceZone: String?,
    gateBlocked: Boolean,
    gateReasons: List<String>,
    technicalSignals: List<TechnicalSignal>,
    allStepsDone: Boolean = false,
): String {
    val v = verdict?.uppercase().orEmpty()
    val hasBull = technicalSignals.any { it.kind == "BULL" }
    val hasBear = technicalSignals.any { it.kind == "BEAR" }
    val hasNeutral = technicalSignals.any { it.kind == "NEUTRAL" }

    if (gateBlocked || gateReasons.isNotEmpty()) {
        if (gates?.premise == "NG") return "🚨 前提崩壊：買わずに撤退／除外を検討"
        val r = gateReasons.ifEmpty { listOf("ゲートNG") }.joinToString("・")
        return "🚫 ゲートNG見送り（$r）"
    }
    if (v == "TRIM") return "💰 目標到達・過熱：一部利確・縮小を検討"
    if (v == "SELL") return "🚨 撤退売り推奨"
    if (v == "DROP") return "🗑️ Watch除外を検討"
    if (allStepsDone) {
        return "✅ 予定枠(100%)購入完了済み：保有継続（さらに買い増すなら追加ステップを作成）"
    }

    return when (priceZone?.uppercase()) {
        "IN_ZONE" -> when {
            hasBear && !hasBull -> "⚖️ 予定枠の半分(50%)で少額打診、または少し下に指値"
            hasBull -> "🚀 予定枠フル(100%)で本買い好機（強気サインあり）"
            hasNeutral -> "🎯 予定枠どおり(80〜100%)で仕込み好機（収縮・節目）"
            else -> "🎯 予定枠どおり(80〜100%)で本買い"
        }
        "NEAR_ZONE" -> when {
            hasBear && !hasBull -> "✋ 警戒サインありのため見送り（買いたい金額まで待つ）"
            hasBull -> "🌱 半分(50%)で今乗る＋残りは買いたい金額に指値"
            else -> "📝 飛びつかず買いたい金額に指値して待つ"
        }
        "ABOVE_ZONE" -> when {
            hasBear -> "✋ 高値圏＋警戒サイン：買わない（保有中なら過熱注意）"
            hasBull -> "✋ 買わない（高値追い禁止・保有継続の安心材料）"
            else -> "✋ 買わない（買いたい金額まで押し目待ち）"
        }
        else -> ""
    }
}

@Composable
internal fun ScoreBreakdownView(
    score: Int?,
    breakdown: ScoreBreakdown?,
    gates: SimpleGates? = null,
    priceZone: String? = null,
    priceDiffPct: Double? = null,
    targetBuyUpper: String? = null,
    technicalSignals: List<TechnicalSignal> = emptyList(),
    actionSuggestion: String? = null,
    scheduleEarly: Boolean = false,
    nextStepNotifyDate: String? = null,
    recentBuyCooldown: Boolean = false,
    lastBuyDate: String? = null,
    daysSinceLastBuy: Int? = null,
    verdict: String? = null,
    allStepsDone: Boolean = false,
    gateBlocked: Boolean = false,
    gateReasons: List<String> = emptyList(),
    fearBypass: Boolean = false,
    fearBypassReason: String? = null,
    onOpenGuide: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    // New 3-gate + price-zone display (no 100-point score)
    if (gates != null) {
        val isBlocked = gateBlocked || gateReasons.isNotEmpty()
        val diffSuffix = when {
            priceDiffPct != null -> {
                val sign = if (priceDiffPct >= 0) "+" else ""
                val upperPart = if (!targetBuyUpper.isNullOrBlank()) " / 上限$targetBuyUpper" else ""
                " ($sign${"%.1f".format(priceDiffPct)}%$upperPart)"
            }
            !targetBuyUpper.isNullOrBlank() -> " (上限$targetBuyUpper)"
            else -> ""
        }
        val (zoneLabel, zoneBg, zoneFg, zoneBorder) = when (priceZone?.uppercase()) {
            "IN_ZONE" -> listOf("🎯 買いたい金額圏内$diffSuffix", Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFF86EFAC))
            "NEAR_ZONE" -> listOf("🟡 目標少し上・お試し$diffSuffix", Color(0xFFE0F2FE), Color(0xFF0369A1), Color(0xFF7DD3FC))
            else -> listOf("✋ 目標より上・押し目待ち$diffSuffix", Color(0xFFF1F5F9), Color(0xFF475569), Color(0xFFCBD5E1))
        }

        Column(
            modifier = modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (isBlocked) {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xFFFEE2E2),
                        border = BorderStroke(1.dp, Color(0xFFFCA5A5)),
                    ) {
                        Text(
                            text = "🚫 ゲートNG（${gateReasons.ifEmpty { listOf("買い見送り") }.joinToString("・")}）",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B),
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                } else {
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = zoneBg as Color,
                        border = BorderStroke(1.dp, zoneBorder as Color),
                    ) {
                        Text(
                            text = zoneLabel as String,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = zoneFg as Color,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                        )
                    }
                }

                listOf(
                    Triple("前提", gates.premise, false),
                    Triple("イベント", gates.event, false),
                    Triple("ナイフ回避", gates.knife, true),
                ).forEach { (label, state, isKnife) ->
                    if (state != null) {
                        val bypassed = isKnife && state == "NG" && fearBypass && !isBlocked
                        val ok = state == "OK" || bypassed
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = when {
                                bypassed -> Color(0xFFFFF7ED)
                                ok -> Color(0xFFF0FDF4)
                                else -> Color(0xFFFEF2F2)
                            },
                            border = BorderStroke(
                                1.dp,
                                when {
                                    bypassed -> Color(0xFFFDBA74)
                                    ok -> Color(0xFFBBF7D0)
                                    else -> Color(0xFFFECACA)
                                },
                            ),
                        ) {
                            Text(
                                text = when {
                                    bypassed -> "🔥 ナイフ(Fear解除)"
                                    ok -> "✅ $label"
                                    else -> "🚫 ${label}NG"
                                },
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = when {
                                    bypassed -> Color(0xFFC2410C)
                                    ok -> Color(0xFF15803D)
                                    else -> Color(0xFFB91C1C)
                                },
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                            )
                        }
                    }
                }

                if (recentBuyCooldown) {
                    val mmdd = lastBuyDate?.takeIf { it.length >= 10 }?.substring(5, 10)?.replace("-", "/")
                    val daysPart = if (daysSinceLastBuy != null) " から${daysSinceLastBuy}日" else ""
                    val label = if (mmdd != null) "⏳ クールダウン中（前回 $mmdd$daysPart / 14日未満）" else "⏳ クールダウン中（14日未満）"
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xFFFEF3C7),
                        border = BorderStroke(1.dp, Color(0xFFFDE68A)),
                    ) {
                        Text(
                            text = label,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF92400E),
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }

                if (scheduleEarly && !recentBuyCooldown) {
                    val mmdd = nextStepNotifyDate?.takeIf { it.length >= 10 }?.substring(5, 10)?.replace("-", "/")
                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color(0xFFF3E8FF),
                        border = BorderStroke(1.dp, Color(0xFFD8B4FE)),
                    ) {
                        Text(
                            text = if (mmdd != null) "🗓️ 時期前（予定 $mmdd / 1段下げ）" else "🗓️ 時期前（1段下げ）",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF6B21A8),
                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }
            }
            val resolvedSuggestion = if (allStepsDone) {
                computeActionSuggestion(verdict, gates, priceZone, isBlocked, gateReasons, technicalSignals, true)
            } else {
                actionSuggestion?.takeIf { it.isNotBlank() }
                    ?: computeActionSuggestion(verdict, gates, priceZone, isBlocked, gateReasons, technicalSignals, false)
            }
            if (resolvedSuggestion.isNotBlank()) {
                val isBuyAction = !isBlocked && !allStepsDone && (
                    priceZone?.uppercase() == "IN_ZONE" ||
                        (priceZone?.uppercase() == "NEAR_ZONE" && technicalSignals.none { it.kind == "BEAR" } && technicalSignals.any { it.kind == "BULL" })
                )
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = when {
                        isBlocked -> Color(0xFFFEF2F2)
                        isBuyAction -> Color(0xFFF0FDF4)
                        else -> Color(0xFFF8FAFC)
                    },
                    border = BorderStroke(
                        1.dp,
                        when {
                            isBlocked -> Color(0xFFFECACA)
                            isBuyAction -> Color(0xFFBBF7D0)
                            else -> Color(0xFFE2E8F0)
                        },
                    ),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "💡 アクション提案: $resolvedSuggestion",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = when {
                            isBlocked -> Color(0xFF991B1B)
                            isBuyAction -> Color(0xFF166534)
                            else -> Color(0xFF334155)
                        },
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
            if (technicalSignals.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "テクニカル:",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF64748B),
                    )
                    technicalSignals.forEach { sig ->
                        val isBull = sig.kind == "BULL"
                        val isBear = sig.kind == "BEAR"
                        val bg = when {
                            isBull -> Color(0xFFECFDF5)
                            isBear -> Color(0xFFFEF2F2)
                            else -> Color(0xFFEFF6FF)
                        }
                        val fg = when {
                            isBull -> Color(0xFF047857)
                            isBear -> Color(0xFFB91C1C)
                            else -> Color(0xFF1D4ED8)
                        }
                        val bd = when {
                            isBull -> Color(0xFFA7F3D0)
                            isBear -> Color(0xFFFECACA)
                            else -> Color(0xFFBFDBFE)
                        }
                        val icon = when {
                            isBull -> "📈"
                            isBear -> "⚠️"
                            else -> "🔎"
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = bg,
                            border = BorderStroke(1.dp, bd),
                        ) {
                            Text(
                                text = "$icon ${sig.name}",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = fg,
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                            )
                        }
                    }
                }

            }
        }
        return
    }

    if (score == null && breakdown == null) return
    val bypassActive = com.example.hibi.data.isFearBypassEffective(breakdown, fearBypass)
    val detectedReasons = detectGateReasons(breakdown, gateBlocked, gateReasons, fearBypass)
    val isBlocked = detectedReasons.isNotEmpty()
    val rawTotal = score ?: breakdown?.computedTotal ?: 0
    val total = if (isBlocked) rawTotal.coerceAtMost(59) else rawTotal
    val gapToTrial = (60 - total).coerceAtLeast(0)
    val gapToFull = (70 - total).coerceAtLeast(0)

    val (bg, fg, border) = when {
        isBlocked -> Triple(Color(0xFFFEE2E2), Color(0xFF991B1B), Color(0xFFFCA5A5))
        total >= 70 -> Triple(Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFF86EFAC))
        total >= 60 -> Triple(Color(0xFFE0F2FE), Color(0xFF0369A1), Color(0xFF7DD3FC))
        else -> Triple(Color(0xFFF1F5F9), Color(0xFF475569), Color(0xFFCBD5E1))
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = bg,
                border = BorderStroke(1.dp, border),
            ) {
                Text(
                    text = "🎯 総合 $total/100点",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = fg,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
            Text(
                text = when {
                    isBlocked -> "🚫 ゲートNG（${detectedReasons.joinToString("・")}）"
                    total >= 70 -> "🚀 本買いライン達成（70点+）"
                    total >= 60 -> "🌱 お試し買い圏（あと ${gapToFull}点 で本買い）"
                    else -> "あと ${gapToTrial}点 でお試し買い（60点基準）"
                },
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = when {
                    isBlocked -> Color(0xFF991B1B)
                    total >= 70 -> Color(0xFF166534)
                    total >= 60 -> Color(0xFF0369A1)
                    else -> Color(0xFF475569)
                },
            )
            if (bypassActive && !isBlocked) {
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = Color(0xFFFFF7ED),
                    border = BorderStroke(1.dp, Color(0xFFFDBA74)),
                ) {
                    Text(
                        text = buildString {
                            append("🔥 Fear連れ安バイパス")
                            if (!fearBypassReason.isNullOrBlank()) {
                                append("（${fearBypassReason.take(28)}）")
                            }
                        },
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFC2410C),
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
            }
            if (onOpenGuide != null) {
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = Color(0xFFEEF2FF),
                    border = BorderStroke(1.dp, Color(0xFFC7D2FE)),
                    modifier = Modifier.clickable { onOpenGuide() },
                ) {
                    Text(
                        text = "📖 見方ガイド →",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF4338CA),
                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
            }
        }

        if (breakdown != null) {
            val axes = listOf(
                ScoreAxisSpec("価格", 30, breakdown.price),
                ScoreAxisSpec("時期", 15, breakdown.timing),
                ScoreAxisSpec("チャート", 20, breakdown.technical, gateThreshold = 9),
                ScoreAxisSpec("イベント", 15, breakdown.event, gateThreshold = 5),
                ScoreAxisSpec("前提", 20, breakdown.fundamental, gateThreshold = 10),
            ).filter { it.value != null }

            if (axes.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    axes.forEach { ax ->
                        val v = ax.value ?: 0
                        val bypassedTech = ax.label == "チャート" && bypassActive
                        val hitGate = ax.gateThreshold != null && v <= ax.gateThreshold && !bypassedTech
                        val ratio = (v.toFloat() / ax.max.toFloat()).coerceIn(0f, 1f)
                        val statusText = when {
                            hitGate -> "🚫 ゲートNG"
                            bypassedTech -> "🔥 連れ安バイパス"
                            ratio >= 0.7f -> "🟢 高い点"
                            ratio >= 0.5f -> "🟡 ふつう"
                            else -> "⚪ 低い点"
                        }
                        val barColor = when {
                            hitGate -> Color(0xFFDC2626)
                            bypassedTech -> Color(0xFFEA580C)
                            ratio >= 0.7f -> Color(0xFF16A34A)
                            ratio >= 0.5f -> Color(0xFFD97706)
                            else -> Color(0xFF94A3B8)
                        }
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = when {
                                hitGate -> Color(0xFFFEF2F2)
                                bypassedTech -> Color(0xFFFFF7ED)
                                else -> Color.White
                            },
                            border = BorderStroke(
                                1.dp,
                                when {
                                    hitGate -> Color(0xFFFCA5A5)
                                    bypassedTech -> Color(0xFFFDBA74)
                                    else -> Color(0xFFE2E8F0)
                                },
                            ),
                            modifier = Modifier.widthIn(min = 84.dp),
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 5.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(ax.label, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                                    Text(
                                        text = " $v/${ax.max}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFF0F172A),
                                    )
                                }
                                LinearProgressIndicator(
                                    progress = { ratio },
                                    color = barColor,
                                    trackColor = Color(0xFFE2E8F0),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(5.dp),
                                )
                                Text(
                                    text = statusText,
                                    fontSize = 9.sp,
                                    fontWeight = if (hitGate) FontWeight.Bold else FontWeight.Normal,
                                    color = if (hitGate) Color(0xFF991B1B) else Color(0xFF64748B),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
