package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.hibi.data.BuyStep
import com.example.hibi.data.StockScenario

private data class PurchaseHistoryEntry(
    val key: String,
    val scenario: StockScenario,
    val step: BuyStep,
    val effectiveDate: String,
    val isEstimatedDate: Boolean,
    val isJp: Boolean,
)

private fun isJpEquity(symbol: String, market: String): Boolean {
    val m = market.uppercase()
    val s = symbol.uppercase()
    if (m.contains("TYO") || m.contains("TSE") || m.contains("JP") || m.contains("東証") || s.endsWith(".T")) {
        return true
    }
    return Regex("^\\d{4}$").matches(s) || Regex("^\\d{3}[A-Z]$").matches(s)
}

@Composable
internal fun StockPurchaseHistoryView(
    scenarios: List<StockScenario>,
) {
    var marketFilter by remember { mutableStateOf("ALL") }

    val allEntries = remember(scenarios) {
        scenarios.flatMap { sc ->
            val jp = isJpEquity(sc.symbol, sc.market)
            sc.steps.filter { it.isDone }.map { st ->
                val doneAt = st.doneAt?.trim().orEmpty()
                val eff = doneAt.ifBlank { st.notifyDate.trim() }
                PurchaseHistoryEntry(
                    key = "${sc.id}_step_${st.step}",
                    scenario = sc,
                    step = st,
                    effectiveDate = eff,
                    isEstimatedDate = doneAt.isBlank(),
                    isJp = jp,
                )
            }
        }.sortedWith(
            compareByDescending<PurchaseHistoryEntry> { it.effectiveDate }
                .thenByDescending { it.step.step },
        )
    }

    val filtered = remember(allEntries, marketFilter) {
        when (marketFilter) {
            "JP" -> allEntries.filter { it.isJp }
            "US" -> allEntries.filter { !it.isJp }
            else -> allEntries
        }
    }

    val uniqueSymbols = remember(allEntries) { allEntries.map { it.scenario.symbol }.distinct().size }
    val latest = allEntries.firstOrNull()

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "🧾 購入履歴一覧 (${allEntries.size}件 / ${uniqueSymbols}銘柄)",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                if (latest != null) {
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = Color(0xFFF0FDF4),
                        border = BorderStroke(1.dp, Color(0xFFBBF7D0)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("最後に反映された購入", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFF166534))
                            Text(
                                text = "${latest.effectiveDate.ifBlank { "-" }} — ${latest.scenario.name} (${latest.scenario.symbol}) 第${latest.step.step}回 (${latest.step.ratio})",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF14532D),
                            )
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = marketFilter == "ALL",
                        onClick = { marketFilter = "ALL" },
                        label = { Text("すべて (${allEntries.size})", fontSize = 11.sp) },
                    )
                    FilterChip(
                        selected = marketFilter == "JP",
                        onClick = { marketFilter = "JP" },
                        label = { Text("🇯🇵 日本 (${allEntries.count { it.isJp }})", fontSize = 11.sp) },
                    )
                    FilterChip(
                        selected = marketFilter == "US",
                        onClick = { marketFilter = "US" },
                        label = { Text("🇺🇸 米国 (${allEntries.count { !it.isJp }})", fontSize = 11.sp) },
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                Text(
                    text = "該当する購入履歴はまだありません。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            items(filtered, key = { it.key }) { rec ->
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = if (rec.isJp) Color(0xFFFEF2F2) else Color(0xFFEFF6FF),
                                    border = BorderStroke(1.dp, if (rec.isJp) Color(0xFFFECACA) else Color(0xFFBFDBFE)),
                                ) {
                                    Text(
                                        text = "${if (rec.isJp) "🇯🇵" else "🇺🇸"} ${rec.scenario.symbol}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (rec.isJp) Color(0xFFB91C1C) else Color(0xFF1D4ED8),
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                    )
                                }
                                Text(
                                    text = rec.scenario.name,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF0F172A),
                                )
                            }
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = if (rec.isEstimatedDate) Color(0xFFFEF3C7) else Color(0xFFDCFCE7),
                            ) {
                                Text(
                                    text = "${if (rec.isEstimatedDate) "予定" else "購入"} ${rec.effectiveDate.ifBlank { "-" }}",
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (rec.isEstimatedDate) Color(0xFF92400E) else Color(0xFF166534),
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                )
                            }
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "✅ 第${rec.step.step}回 (${rec.step.ratio})",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF166534),
                            )
                            if (rec.scenario.holdingQuantity.isNotBlank() || rec.scenario.averageCost.isNotBlank()) {
                                Text(
                                    text = "💼 ${rec.scenario.holdingQuantity.ifBlank { "-" }} / 平均 ${rec.scenario.averageCost.ifBlank { "-" }}",
                                    fontSize = 11.sp,
                                    color = Color(0xFF334155),
                                )
                            }
                        }

                        if (rec.step.aim.isNotBlank()) {
                            Text(
                                text = "狙い: ${rec.step.aim}",
                                fontSize = 11.sp,
                                color = Color(0xFF475569),
                            )
                        }
                    }
                }
            }
        }
    }
}
