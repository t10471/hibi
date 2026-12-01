package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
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

private data class ScoreAxisSpec(
    val label: String,
    val max: Int,
    val value: Int?,
)

@Composable
internal fun ScoreBreakdownView(
    score: Int?,
    breakdown: ScoreBreakdown?,
    modifier: Modifier = Modifier,
) {
    if (score == null && breakdown == null) return
    val total = score ?: breakdown?.computedTotal ?: 0
    val (bg, fg, border, tierLabel) = when {
        total >= 70 -> listOf(Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFF86EFAC), "買い好機 (70+)")
        total >= 55 -> listOf(Color(0xFFFEF3C7), Color(0xFF92400E), Color(0xFFFDE68A), "あと一歩 (55〜69)")
        else -> listOf(Color(0xFFF1F5F9), Color(0xFF475569), Color(0xFFCBD5E1), "待機圏 (54以下)")
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(
                shape = RoundedCornerShape(999.dp),
                color = bg as Color,
                border = BorderStroke(1.dp, border as Color),
            ) {
                Text(
                    text = "🎯 総合 $total/100点",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = fg as Color,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
            Text(
                text = tierLabel as String,
                fontSize = 11.sp,
                color = Color(0xFF64748B),
            )
        }

        if (breakdown != null) {
            val axes = listOf(
                ScoreAxisSpec("価格", 30, breakdown.price),
                ScoreAxisSpec("時期", 15, breakdown.timing),
                ScoreAxisSpec("チャート", 20, breakdown.technical),
                ScoreAxisSpec("イベント", 15, breakdown.event),
                ScoreAxisSpec("前提", 20, breakdown.fundamental),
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
                        val ratio = (v.toFloat() / ax.max.toFloat()).coerceIn(0f, 1f)
                        val barColor = when {
                            ratio >= 0.7f -> Color(0xFF16A34A)
                            ratio >= 0.5f -> Color(0xFFD97706)
                            else -> Color(0xFF94A3B8)
                        }
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                            modifier = Modifier.widthIn(min = 76.dp),
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(ax.label, fontSize = 10.sp, color = Color(0xFF334155))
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
                                        .height(4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
