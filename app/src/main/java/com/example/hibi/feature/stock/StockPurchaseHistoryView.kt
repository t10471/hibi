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
import com.example.hibi.data.StockScenario
import com.example.hibi.data.StockTrade
import java.util.Locale

private fun isJpTrade(symbol: String, market: String, currency: String): Boolean {
    if (currency.uppercase() == "JPY") return true
    val m = market.uppercase()
    val s = symbol.uppercase()
    if (m.contains("TYO") || m.contains("TSE") || m.contains("JP") || m.contains("東証") || s.endsWith(".T")) {
        return true
    }
    return Regex("^\\d{4}$").matches(s) || Regex("^\\d{3}[A-Z]$").matches(s)
}

private fun formatTradeMoney(amount: Double, currency: String): String =
    if (currency.uppercase() == "JPY") {
        "${String.format(Locale.JAPAN, "%,.0f", amount)}円"
    } else {
        "$${String.format(Locale.US, "%,.2f", amount)}"
    }

private fun formatTradePrice(price: Double, currency: String): String =
    if (currency.uppercase() == "JPY") {
        val isWhole = kotlin.math.abs(price - kotlin.math.round(price)) < 0.001
        if (isWhole) "${String.format(Locale.JAPAN, "%,.0f", price)}円"
        else "${String.format(Locale.JAPAN, "%,.2f", price)}円"
    } else {
        "$${String.format(Locale.US, "%,.2f", price)}"
    }

private fun formatQty(qty: Double): String =
    if (kotlin.math.abs(qty - kotlin.math.round(qty)) < 1e-6) {
        "${qty.toLong()}株"
    } else {
        "${qty}株"
    }

@Composable
internal fun StockPurchaseHistoryView(
    trades: List<StockTrade>,
    scenarios: List<StockScenario>,
) {
    var marketFilter by remember { mutableStateOf("ALL") }

    val scenarioBySymbol = remember(scenarios) {
        scenarios.associateBy { it.symbol.uppercase() }
    }

    val filtered = remember(trades, marketFilter) {
        when (marketFilter) {
            "JP" -> trades.filter { isJpTrade(it.symbol, it.market, it.currency) }
            "US" -> trades.filter { !isJpTrade(it.symbol, it.market, it.currency) }
            else -> trades
        }
    }

    val uniqueSymbols = remember(trades) { trades.map { it.symbol.uppercase() }.distinct().size }
    val latest = trades.firstOrNull()

    val holdingsWithoutTrades = remember(scenarios, trades) {
        val tradedSet = trades.map { it.symbol.uppercase() }.toSet()
        scenarios
            .filter { it.effectiveStatus == "HOLDING" && it.symbol.uppercase() !in tradedSet }
            .sortedBy { it.symbol }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "🧾 約定・購入履歴 (${trades.size}件 / ${uniqueSymbols}銘柄)",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                )
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFF0FDF4),
                    border = BorderStroke(1.dp, Color(0xFFBBF7D0)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(
                            "📌 最終連携済みの約定（ここまで反映済み）",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF166534),
                        )
                        if (latest != null) {
                            val total = latest.totalAmount ?: (latest.quantity * latest.unitPrice)
                            val name = latest.name.ifBlank { scenarioBySymbol[latest.symbol.uppercase()]?.name ?: latest.symbol }
                            val sideLabel = if (latest.side == "SELL") "売付" else "買付"
                            Text(
                                text = "${latest.tradeDate} — $name (${latest.symbol})",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF14532D),
                            )
                            Text(
                                text = "$sideLabel ${formatQty(latest.quantity)} × ${formatTradePrice(latest.unitPrice, latest.currency)} ＝ ${formatTradeMoney(total, latest.currency)}",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFF166534),
                            )
                        } else {
                            Text(
                                text = "まだ約定明細は登録されていません。",
                                fontSize = 12.sp,
                                color = Color(0xFF475569),
                            )
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = marketFilter == "ALL",
                        onClick = { marketFilter = "ALL" },
                        label = { Text("すべて (${trades.size})", fontSize = 11.sp) },
                    )
                    FilterChip(
                        selected = marketFilter == "JP",
                        onClick = { marketFilter = "JP" },
                        label = {
                            Text(
                                "🇯🇵 日本 (${trades.count { isJpTrade(it.symbol, it.market, it.currency) }})",
                                fontSize = 11.sp,
                            )
                        },
                    )
                    FilterChip(
                        selected = marketFilter == "US",
                        onClick = { marketFilter = "US" },
                        label = {
                            Text(
                                "🇺🇸 米国 (${trades.count { !isJpTrade(it.symbol, it.market, it.currency) }})",
                                fontSize = 11.sp,
                            )
                        },
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                Text(
                    text = "連携済みの約定履歴はまだありません。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            items(filtered, key = { it.id.ifBlank { "${it.tradeDate}_${it.symbol}_${it.quantity}" } }) { t ->
                val isJp = isJpTrade(t.symbol, t.market, t.currency)
                val total = t.totalAmount ?: (t.quantity * t.unitPrice)
                val sc = scenarioBySymbol[t.symbol.uppercase()]
                val isSell = t.side == "SELL"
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
                                    color = if (isJp) Color(0xFFFEF2F2) else Color(0xFFEFF6FF),
                                    border = BorderStroke(1.dp, if (isJp) Color(0xFFFECACA) else Color(0xFFBFDBFE)),
                                ) {
                                    Text(
                                        text = "${if (isJp) "🇯🇵" else "🇺🇸"} ${t.symbol}",
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = if (isJp) Color(0xFFB91C1C) else Color(0xFF1D4ED8),
                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                    )
                                }
                                Text(
                                    text = t.name.ifBlank { sc?.name ?: t.symbol },
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF0F172A),
                                )
                            }
                            Text(
                                text = t.tradeDate,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFF334155),
                            )
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (isSell) Color(0xFFFEE2E2) else Color(0xFFDCFCE7),
                            ) {
                                Text(
                                    text = "${if (isSell) "売付" else "買付"} ${formatQty(t.quantity)} × ${formatTradePrice(t.unitPrice, t.currency)}",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (isSell) Color(0xFF991B1B) else Color(0xFF166534),
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = formatTradeMoney(total, t.currency),
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = Color(0xFF0F172A),
                                )
                                val fxParts = buildList {
                                    if (t.fee != null) add("手数料 ${formatTradeMoney(t.fee, t.currency)}")
                                    if (t.fxRate != null) add("為替 ¥${"%.2f".format(t.fxRate)}")
                                    if (t.totalAmountJpy != null && !t.currency.equals("JPY", ignoreCase = true)) {
                                        add("¥${"%,.0f".format(t.totalAmountJpy)}")
                                    }
                                }
                                if (fxParts.isNotEmpty()) {
                                    Text(
                                        text = fxParts.joinToString(" / "),
                                        fontSize = 10.sp,
                                        color = Color(0xFF64748B),
                                    )
                                }
                            }
                        }

                        val metaNote = listOf(t.broker, t.note).filter { it.isNotBlank() }.joinToString(" / ")
                        if (metaNote.isNotBlank()) {
                            Text(text = metaNote, fontSize = 11.sp, color = Color(0xFF475569))
                        }
                    }
                }
            }
        }

        if (holdingsWithoutTrades.isNotEmpty()) {
            item {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = Color(0xFFFFFBEB),
                    border = BorderStroke(1.dp, Color(0xFFFDE68A)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "⚠️ 約定明細が未連携の保有銘柄 (${holdingsWithoutTrades.size}銘柄)",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF92400E),
                        )
                        holdingsWithoutTrades.forEach { sc ->
                            Text(
                                text = "• ${sc.symbol} (${sc.name}): ${sc.holdingQuantity.ifBlank { "数量未設定" }} / 平均 ${sc.averageCost.ifBlank { "単価未設定" }}",
                                fontSize = 11.sp,
                                color = Color(0xFF78350F),
                            )
                        }
                    }
                }
            }
        }
    }
}
