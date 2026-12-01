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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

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
                    text = "📖 株シナリオ＆買い時スコアの見方",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "毎朝 AI が何をチェックして「今買うべきか / 待つか」を決めているかをまとめました。",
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
                    Triple("STEP 1：Watch 登録", "月曜のAI提案にチェックを入れるか新規登録すると監視リストに入ります。", Color(0xFFEFF6FF)),
                    Triple("STEP 2：毎朝08:17に100点採点", "最新株価やニュースを調べ、合計70点以上で買いサイン(BUY/ADD)＋通知が届きます。", Color(0xFFDCFCE7)),
                    Triple("STEP 3：買ったらチェック", "第1回ステップにチェックを入れると「💼 保有中」になり、以降は買い増し・利確を監視します。", Color(0xFFFEF3C7)),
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
            GuideSectionCard(title = "2. 即見送りゲート＆「100点スコア」の見方") {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFFEF2F2),
                    border = BorderStroke(1.dp, Color(0xFFFECACA)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "🚫 先にチェックする「即見送りゲート条件」（1つでも該当で無条件見送り）",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B),
                        )
                        GATE_CONDITION_GUIDES.forEach { (axis, desc) ->
                            Text("• $axis：$desc", fontSize = 11.sp, color = Color(0xFF7F1D1D))
                        }
                    }
                }
                Text(
                    text = "ゲートを通過した場合は「お試し買い（60〜69点）」「本買い（70点+）」の2段階で判断します。",
                    fontSize = 12.sp,
                    lineHeight = 17.sp,
                    color = Color(0xFF334155),
                )
                Spacer(Modifier.height(2.dp))
                listOf(
                    Triple("70〜100点 → 🚀 本買い好機 (BUY / ADD)", "予定額でしっかりエントリー可（通知あり）", Color(0xFFDCFCE7) to Color(0xFF166534)),
                    Triple("60〜69点 → 🌱 お試し買い圏 (BUY / ADD)", "ゲート通過済み。少額打診ならエントリー可（通知あり）", Color(0xFFE0F2FE) to Color(0xFF0369A1)),
                    Triple("0〜59点 / 🚫 ゲートNG → ✋ 様子見・見送り", "割高・時期尚早、またはゲート条件に該当", Color(0xFFF1F5F9) to Color(0xFF475569)),
                ).forEach { (title, detail, colors) ->
                    Surface(shape = RoundedCornerShape(8.dp), color = colors.first, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(8.dp)) {
                            Text(title, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = colors.second)
                            Text(detail, fontSize = 11.sp, color = colors.second)
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFF8FAFC),
                    border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("ゲージの色の意味", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                        Text("🟢 良好（70%以上）：合格ライン", fontSize = 11.sp, color = Color(0xFF166534))
                        Text("🟡 あと少し（50〜69%）：惜しい状態", fontSize = 11.sp, color = Color(0xFF92400E))
                        Text("⚪ 待ち要因（50%未満）：ここが低く「待ち」になっている原因", fontSize = 11.sp, color = Color(0xFF475569))
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = "例：総合 57点（あと13点）で「前提 16/20 🟢」「価格 12/30 ⚪」なら、会社は良いけれど今の株価が高いので下がるのを待つ状態です。",
                            fontSize = 11.sp,
                            lineHeight = 16.sp,
                            color = Color(0xFF1E293B),
                        )
                    }
                }
            }
        }

        item {
            GuideSectionCard(title = "3. 5つのチェック項目（計100点）") {
                SCORING_AXIS_GUIDES.forEach { g ->
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFFF8FAFC),
                        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = "${g.label}（満点 ${g.max}点）— ${g.question}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF0F172A),
                            )
                            Surface(shape = RoundedCornerShape(6.dp), color = Color(0xFFF0FDF4), modifier = Modifier.fillMaxWidth()) {
                                Text("🟢 高い点：${g.high}", fontSize = 11.sp, color = Color(0xFF166534), modifier = Modifier.padding(6.dp))
                            }
                            Surface(shape = RoundedCornerShape(6.dp), color = Color(0xFFFFFBEB), modifier = Modifier.fillMaxWidth()) {
                                Text("🟡 ふつう：${g.mid}", fontSize = 11.sp, color = Color(0xFF92400E), modifier = Modifier.padding(6.dp))
                            }
                            Surface(shape = RoundedCornerShape(6.dp), color = Color(0xFFF1F5F9), modifier = Modifier.fillMaxWidth()) {
                                Text("⚪ 低い点：${g.low}", fontSize = 11.sp, color = Color(0xFF475569), modifier = Modifier.padding(6.dp))
                            }
                        }
                    }
                }
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFFEF3C7),
                    border = BorderStroke(1.dp, Color(0xFFFDE68A)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = "⚠️ 安全ブレーキ（即見送りゲート・上限59点）\n$SCORING_SAFETY_CAP_NOTE",
                        fontSize = 11.sp,
                        lineHeight = 16.sp,
                        color = Color(0xFF92400E),
                        modifier = Modifier.padding(9.dp),
                    )
                }
            }
        }

        item {
            GuideSectionCard(title = "4. 判定バッジの意味一覧") {
                listOf(
                    "🚀 BUY (60+お試し / 70+本買い)" to "未保有銘柄の購入好機です（60〜69点は少額、70+は本買い）。",
                    "➕ ADD (60+お試し / 70+本買い)" to "保有中銘柄の買い増し好機です（60〜69点は少額、70+は本買い）。",
                    "✋ WATCH (59点以下 / ゲートNG)" to "まだ買わずに様子見。あと何点かはバーに出ます。",
                    "💼 HOLD" to "保有中銘柄の継続保有（今は買増も売却もしない）。",
                    "⛔ TRIM" to "前提崩壊や過熱時の利確・撤退警戒サインです。",
                    "🗑️ DROP" to "未保有 Watch の入れ替え提案（削除は手動）。",
                ).forEach { (badge, desc) ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(badge, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFF0F172A))
                        Text(desc, fontSize = 11.sp, color = Color(0xFF334155), modifier = Modifier.weight(1f))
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
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            content()
        }
    }
}
