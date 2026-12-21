package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class SignalGuideItem(
    val id: String,
    val name: String,
    val kind: String, // BULL / BEAR / NEUTRAL
    val desc: String,
)

private val SIGNAL_GUIDE_GROUPS: List<Pair<String, List<SignalGuideItem>>> = listOf(
    "📈 移動平均線系（トレンド・クロス）" to listOf(
        SignalGuideItem(
            "gc",
            "ゴールデンクロス（5/25日・50/200日）",
            "BULL",
            "短期線が長期線を下から上抜けた上昇転換サイン。5/25日は短期の反発初動、50/200日は中長期の上昇入りを示唆。",
        ),
        SignalGuideItem(
            "dc",
            "デッドクロス（5/25日・50/200日）",
            "BEAR",
            "短期線が長期線を上から下抜けた下落転換サイン。買いたい金額圏内でもサイズを半分に抑えるなど慎重に対応。",
        ),
        SignalGuideItem(
            "perfect_order",
            "パーフェクトオーダー（上昇 / 下降）",
            "NEUTRAL",
            "5日・20日・50日線が順番に並ぶ強いトレンド状態。上昇は順調、下降は逆張り注意。",
        ),
    ),
    "🕯️ 酒田五法（ローソク足）" to listOf(
        SignalGuideItem("akasanpei", "赤三兵", "BULL", "陽線が3営業日連続で終値・安値を切り上げる強い買いサイン。底値圏での反発信頼度が高い。"),
        SignalGuideItem("kurosanpei", "黒三兵（三羽烏）", "BEAR", "陰線が3営業日連続で終値・高値を切り下げる強い売り圧力サイン。"),
        SignalGuideItem("akenomyojo", "三川明けの明星", "BULL", "大陰線 → 小実体 → 大陽線と続く代表的な底打ち反転パターン。"),
        SignalGuideItem("yoinomyojo", "三川宵の明星", "BEAR", "大陽線 → 小実体 → 大陰線と続く天井圏の反転警戒パターン。"),
        SignalGuideItem("sanku", "三空叩き込み / 三空踏み上げ", "NEUTRAL", "3日連続で窓を空けて急落（反発警戒）または急騰（過熱警戒）した状態。"),
        SignalGuideItem("tsutsumi", "陽の包み足 / 陰の包み足", "NEUTRAL", "前日の実体を翌日の逆方向の足が丸ごと包む転換サイン。"),
        SignalGuideItem("harami", "ハラミ足（勢い一服）", "NEUTRAL", "前日の値幅内に収まる小動き。下落の勢いが止まり動き出す前兆。"),
        SignalGuideItem("pinbar", "長い下ヒゲ / 長い上ヒゲ", "NEUTRAL", "長い下ヒゲは強い買い戻し（📈）、長い上ヒゲは戻り売りの重さ（⚠️）。"),
    ),
    "🔎 パターン・ボラティリティ・出来高・水準" to listOf(
        SignalGuideItem("bb_reenter", "ボリバン -2σ内復帰", "BULL", "-2σ割れ急落後に終値でバンド内へ戻った急落一服サイン。"),
        SignalGuideItem("bb_overheat", "ボリバン +2σ突破（過熱）", "BEAR", "+2σを上抜けた短期過熱状態。飛びつき回避・押し目待ち。"),
        SignalGuideItem("bb_squeeze", "ボリバンスクイーズ", "NEUTRAL", "バンド幅が極端に狭まりエネルギーを蓄積中。大きな動きの前兆。"),
        SignalGuideItem("macd_cross", "MACD 買いクロス / 売りクロス", "NEUTRAL", "MACD線がシグナル線を上抜けると勢い好転（📈）、下抜けると減速（⚠️）。"),
        SignalGuideItem("vcp", "VCP収縮（値幅・出来高減）", "NEUTRAL", "値幅と出来高が細って売り枯れが進行。買いたい金額圏内なら好仕込み時。"),
        SignalGuideItem("double_bottom", "ダブルボトム（W字） / ダブルトップ（M字）", "NEUTRAL", "近い水準で2回底を打つW字（📈底打ち）と2回天井で跳ね返されるM字（⚠️警戒）。"),
        SignalGuideItem("obv_div", "OBV 強気ダイバージェンス", "BULL", "株価は安値圏でも出来高累積（OBV）が上昇。大口の買い集め兆候。"),
        SignalGuideItem("fibo", "フィボナッチ押し目圏（38.2/50/61.8%）", "NEUTRAL", "直近上昇幅に対する代表的な押し目水準付近にいる状態。"),
    ),
)

@Composable
internal fun StockGuideView(
    onOpenScenarios: () -> Unit,
    onOpenReports: () -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "📖 株シナリオ＆買い時・サインの見方",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "「3つの除外ゲート × 買いたい金額」のシンプル判定と、テクニカルサインによるサイズ・指値調整の考え方です。",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = onOpenScenarios) {
                        Text("📊 シナリオ一覧へ", fontSize = 12.sp)
                    }
                    OutlinedButton(onClick = onOpenReports) {
                        Text("🤖 レポート一覧へ", fontSize = 12.sp)
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "1. 基本の使い方（3ステップ）") {
                listOf(
                    Triple("STEP 1：Watch 登録", "月曜08:43の週次レポート（yfinance裏取り＋自己批判ループ済み）からチェックを入れるか手動登録します。", Color(0xFFEFF6FF)),
                    Triple("STEP 2：相場前に自動チェック（日本08:15 / 米国22:00）", "yfinance確定データと最新ニュースを照合し、「3ゲート × 買いたい金額」で判定＋アクション提案を出します。", Color(0xFFDCFCE7)),
                    Triple("STEP 3：買ったらチェック", "購入ステップにチェックを入れると「💼 保有中」になり、以降は買い増し・利確・撤退を監視します。", Color(0xFFFEF3C7)),
                ).forEach { (title, desc, bg) ->
                    Surface(shape = RoundedCornerShape(8.dp), color = bg, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(title, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                            Text(desc, fontSize = 11.sp, lineHeight = 16.sp, color = Color(0xFF334155))
                        }
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "2. ベース判定：3つの除外ゲート × 買いたい金額") {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFFEF2F2),
                    border = BorderStroke(1.dp, Color(0xFFFECACA)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "🚫 3つの除外ゲート（1つでも NG なら無条件で買わない）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B),
                        )
                        Text("• 前提ゲート（不可逆）：下方修正・業績悪化等で前提崩壊 → SELL / DROP", fontSize = 11.sp, color = Color(0xFF7F1D1D))
                        Text("• イベントゲート（不可逆）：3営業日以内に個別決算・増資等あり → 見送り（定例マクロのみでは見送らない）", fontSize = 11.sp, color = Color(0xFF7F1D1D))
                        Text("• 落ちるナイフゲート：直近安値更新＋大陰線/出来高増で続落中 → 見送り。2日連続安値不更新・下ヒゲ/ハラミ/陽線・売り枯れ・RSI上向き反転のいずれかで解除。", fontSize = 11.sp, color = Color(0xFF7F1D1D))
                    }
                }
                Spacer(Modifier.height(2.dp))
                listOf(
                    Triple("🎯 買いたい金額以下（IN_ZONE）", "3ゲート通過＋目標上限 0%以下 → BUY / ADD（本買い好機）", Color(0xFFDCFCE7) to Color(0xFF166534)),
                    Triple("🟡 目標上限 +3%以内（NEAR_ZONE）", "3ゲート通過＋わずかに上 → お試し買い、または買いたい金額に指値", Color(0xFFE0F2FE) to Color(0xFF0369A1)),
                    Triple("✋ 目標上限 +3%超（ABOVE_ZONE）", "高値追い禁止 → どれだけ好調でも HOLD / WATCH（押し目待ち）", Color(0xFFF1F5F9) to Color(0xFF475569)),
                ).forEach { (title, detail, colors) ->
                    Surface(shape = RoundedCornerShape(8.dp), color = colors.first, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(8.dp)) {
                            Text(title, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.second)
                            Text(detail, fontSize = 11.sp, color = colors.second)
                        }
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "3. テクニカルサイン × アクション提案ルール") {
                Text(
                    text = "「買う／買わない」はベース（3ゲート×買いたい金額）で決め、サインは「買う量（フル/半分）」と「買い方（成行/指値）」の調整に使います。",
                    fontSize = 11.sp,
                    lineHeight = 16.sp,
                    color = Color(0xFF334155),
                )
                listOf(
                    "🎯 買いたい金額以下" to listOf(
                        "📈 強気サインあり → 🚀 予定枠フル(100%)で本買い",
                        "🔎 サインなし/収縮 → 🎯 予定枠どおり(80〜100%)",
                        "⚠️ 警戒サインあり → ⚖️ 半分(50%)打診 or 少し下に指値",
                    ),
                    "🟡 目標上限 +3%以内" to listOf(
                        "📈 強気サインあり → 🌱 半分(50%)で今乗る＋残り指値",
                        "🔎 サインなし/収縮 → 📝 買いたい金額に指値して待つ",
                        "⚠️ 警戒サインあり → ✋ 見送り（買いたい金額まで待つ）",
                    ),
                    "✋ 目標上限 +3%超" to listOf(
                        "全パターン → ✋ 買わない（高値追い禁止・過熱時は一部利確検討）",
                    ),
                ).forEach { (header, lines) ->
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFFF8FAFC),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(header, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                            lines.forEach { line ->
                                Text(line, fontSize = 11.sp, color = Color(0xFF334155))
                            }
                        }
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "4. 検出されるテクニカルサインの見方") {
                Text(
                    text = "yfinance の確定日足データから機械検出されます（📈強気 / ⚠️警戒 / 🔎収縮・節目）。",
                    fontSize = 11.sp,
                    color = Color(0xFF64748B),
                )
                SIGNAL_GUIDE_GROUPS.forEach { (groupTitle, items) ->
                    Text(
                        text = groupTitle,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0F172A),
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    items.forEach { sig ->
                        val bg = when (sig.kind) {
                            "BULL" -> Color(0xFFF0FDF4)
                            "BEAR" -> Color(0xFFFEF2F2)
                            else -> Color(0xFFF8FAFC)
                        }
                        val fg = when (sig.kind) {
                            "BULL" -> Color(0xFF047857)
                            "BEAR" -> Color(0xFFB91C1C)
                            else -> Color(0xFF1E3A8A)
                        }
                        val icon = when (sig.kind) {
                            "BULL" -> "📈"
                            "BEAR" -> "⚠️"
                            else -> "🔎"
                        }
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = bg,
                            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                modifier = Modifier.padding(8.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                SignalMiniChart(diagramId = sig.id)
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    Text("$icon ${sig.name}", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = fg)
                                    Text(sig.desc, fontSize = 11.sp, lineHeight = 15.sp, color = Color(0xFF334155))
                                }
                            }
                        }
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "5. 判定バッジの意味一覧") {
                listOf(
                    "🚀 BUY（初回買い好機）" to "未保有（Watch）銘柄が3ゲート通過＆買いたい金額圏内（または+3%以内）。通知が届きます。",
                    "➕ ADD（買い増し好機）" to "保有中銘柄が3ゲート通過＆買いたい金額圏内（または+3%以内）。通知が届きます。",
                    "✋ HOLD / WATCH（様子見・待機）" to "買いたい金額より +3% 超高いか、イベント直前・落ちるナイフで待機中。",
                    "⚠️ TRIM（一部利確・縮小検討）" to "目標株価到達や過熱・軽微な逆風による縮小検討サイン。",
                    "🚨 SELL（撤退売り推奨）" to "下方修正・業績悪化で前提崩壊した場合の撤退アラート。",
                    "🗑️ DROP（Watch除外提案）" to "未保有銘柄で前提崩壊や構造的逆風が発生した場合の除外提案。",
                ).forEach { (badge, desc) ->
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFFF8FAFC),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(badge, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                            Text(desc, fontSize = 11.sp, color = Color(0xFF334155))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GuideSectionCard(
    title: String,
    content: @Composable () -> Unit,
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
            )
            content()
        }
    }
}
