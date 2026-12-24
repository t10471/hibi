package com.example.hibi.feature.stock

import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.hibi.data.GeminiMonthlyUsage
import com.example.hibi.data.GeminiUsageTracker
import com.example.hibi.data.NewWatchCandidate
import com.example.hibi.data.StockAutomationSettings
import com.example.hibi.data.StockChannelBrief
import com.example.hibi.data.StockReport
import com.example.hibi.data.StockReportVerdict
import com.example.hibi.data.extractCurrentPrice
import kotlin.math.roundToLong

@Composable
fun StockReportsView(
    reports: List<StockReport>,
    channelBriefs: List<StockChannelBrief> = emptyList(),
    activeSymbols: Set<String>,
    holdingSymbols: Set<String>,
    watchSymbols: Set<String>,
    automationSettings: StockAutomationSettings,
    currentUsage: GeminiMonthlyUsage,
    onToggleAutomation: (Boolean) -> Unit,
    onUpdateBudgetJpy: (Long) -> Unit,
    onToggleWatchCandidate: (NewWatchCandidate, Boolean) -> Unit,
    onArchiveSymbol: (String) -> Unit,
    onDeleteSymbol: (String) -> Unit,
    onDelete: (StockReport) -> Unit,
    onOpenGuide: (() -> Unit)? = null,
) {
    var filter by remember { mutableStateOf("all") }
    var deletingReport by remember { mutableStateOf<StockReport?>(null) }
    var deletingSymbolProposal by remember { mutableStateOf<String?>(null) }

    val filtered = remember(reports, filter) {
        if (filter == "all") reports else reports.filter { it.type == filter }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            AutomationControlCard(
                settings = automationSettings,
                usage = currentUsage,
                onToggleAutomation = onToggleAutomation,
                onUpdateBudgetJpy = onUpdateBudgetJpy,
            )
        }

        item {
            ScoringLogicCard(onOpenGuide = onOpenGuide)
        }

        if (channelBriefs.isNotEmpty()) {
            item {
                ChannelBriefsCard(briefs = channelBriefs)
            }
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf(
                    "all" to "すべて",
                    "daily_action" to "🎯 毎朝判定",
                    "weekly_screener" to "🔭 月曜週次候補",
                    "weekly_review" to "🔄 金曜見直し",
                    "daily_market" to "🌍 過去地合い",
                    "daily_gatekeeper" to "🛡️ 旧門番",
                ).forEach { (id, label) ->
                    FilterChip(
                        selected = filter == id,
                        onClick = { filter = id },
                        label = { Text(label, fontSize = 12.sp) },
                    )
                }
            }
        }

        if (filtered.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 48.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("🤖", fontSize = 36.sp)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = "まだ AI レポートがありません",
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(4.dp))
                        Text(
                            text = "GitHub Actions の平日毎朝 08:17 実行後に\n自動でここに届きます",
                            fontSize = 12.sp,
                            color = Color.Gray,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        } else {
            items(filtered, key = { it.id }) { report ->
                StockReportCard(
                    report = report,
                    activeSymbols = activeSymbols,
                    holdingSymbols = holdingSymbols,
                    watchSymbols = watchSymbols,
                    initiallyExpanded = filtered.firstOrNull()?.id == report.id,
                    onToggleWatchCandidate = onToggleWatchCandidate,
                    onArchiveSymbol = onArchiveSymbol,
                    onRequestDeleteSymbol = { sym -> deletingSymbolProposal = sym },
                    onOpenGuide = onOpenGuide,
                    onDelete = { deletingReport = report },
                )
            }
        }
    }

    deletingSymbolProposal?.let { sym ->
        AlertDialog(
            onDismissRequest = { deletingSymbolProposal = null },
            title = { Text("🗑️ 削除提案を承認して削除") },
            text = { Text("「$sym」のシナリオを完全に削除しますか？（履歴を残す場合は「見送り」を選べます）") },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDeleteSymbol(sym)
                        deletingSymbolProposal = null
                    },
                ) {
                    Text("削除する", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { deletingSymbolProposal = null }) { Text("キャンセル") }
            },
        )
    }

    deletingReport?.let { item ->
        AlertDialog(
            onDismissRequest = { deletingReport = null },
            title = { Text("レポートを削除") },
            text = { Text("「${item.title}」を削除しますか？") },
            confirmButton = {
                TextButton(
                    onClick = {
                        onDelete(item)
                        deletingReport = null
                    }
                ) {
                    Text("削除", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { deletingReport = null }) { Text("キャンセル") }
            },
        )
    }
}

@Composable
private fun StockReportCard(
    report: StockReport,
    activeSymbols: Set<String>,
    holdingSymbols: Set<String>,
    watchSymbols: Set<String>,
    initiallyExpanded: Boolean,
    onToggleWatchCandidate: (NewWatchCandidate, Boolean) -> Unit,
    onArchiveSymbol: (String) -> Unit,
    onRequestDeleteSymbol: (String) -> Unit,
    onOpenGuide: (() -> Unit)? = null,
    onDelete: () -> Unit,
) {
    var expanded by remember(report.id) { mutableStateOf(initiallyExpanded) }

    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { expanded = !expanded },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Surface(
                            color = MaterialTheme.colorScheme.primaryContainer,
                            shape = RoundedCornerShape(4.dp),
                        ) {
                            Text(
                                text = report.date,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                        if (report.model.isNotBlank()) {
                            Surface(
                                color = Color(0xFFF5F3FF),
                                shape = RoundedCornerShape(4.dp),
                            ) {
                                Text(
                                    text = report.model,
                                    fontSize = 10.sp,
                                    color = Color(0xFF6D28D9),
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = report.title,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                    )
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onDelete, modifier = Modifier.size(32.dp)) {
                        Icon(
                            Icons.Filled.Delete,
                            contentDescription = "削除",
                            tint = Color.Gray,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                    Icon(
                        imageVector = if (expanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
            }

            val overview = remember(report.id, report.content) {
                parseReportOverview(report.content)
            }
            if (!overview.isEmpty) {
                ReportOverviewSummaryCard(overview = overview)
            }

            var selectedVerdict by remember(report.id) { mutableStateOf<StockReportVerdict?>(null) }
            var showAllScores by remember(report.id) { mutableStateOf(false) }
            if (report.verdicts.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 8.dp)
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    report.verdicts.forEach { v ->
                        val meta = verdictUiMeta(v.verdict)
                        val symUpper = v.symbol.trim().uppercase()
                        val isUnownedWatch = watchSymbols.contains(symUpper) && !holdingSymbols.contains(symUpper)
                        val isSelected = selectedVerdict?.symbol == v.symbol
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = meta.bgColor,
                            border = BorderStroke(if (isSelected) 2.dp else 1.dp, if (isSelected) meta.fgColor else meta.borderColor),
                            modifier = Modifier.clickable {
                                selectedVerdict = if (isSelected) null else v
                            },
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            ) {
                                val curPrice = extractCurrentPrice(v.currentPrice, v.oneLiner)
                                Text(
                                    text = buildString {
                                        append(v.symbol)
                                        if (curPrice.isNotBlank()) append(" $curPrice")
                                        append(": ${meta.badgeLabel}")
                                        if (v.score != null) append(" (${v.score}点)")
                                    },
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = meta.fgColor,
                                )
                                if (isUnownedWatch) {
                                    Icon(
                                        Icons.Filled.Delete,
                                        contentDescription = "保有していないWatch銘柄を削除",
                                        tint = Color(0xFFDC2626),
                                        modifier = Modifier
                                            .size(14.dp)
                                            .clickable { onRequestDeleteSymbol(v.symbol) },
                                    )
                                }
                            }
                        }
                    }
                }
                if (report.verdicts.any { it.gates != null || it.score != null || it.scoreBreakdown != null }) {
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = Color(0xFFEEF2FF),
                        border = BorderStroke(1.dp, Color(0xFFC7D2FE)),
                        modifier = Modifier
                            .padding(top = 6.dp)
                            .clickable { showAllScores = !showAllScores },
                    ) {
                        Text(
                            text = if (showAllScores) "▲ スコア内訳を閉じる" else "📊 全銘柄のスコア内訳を見る",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF4338CA),
                            modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                        )
                    }
                    AnimatedVisibility(visible = showAllScores) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            report.verdicts.forEach { v ->
                                Surface(
                                    shape = RoundedCornerShape(6.dp),
                                    color = Color(0xFFF8FAFC),
                                    border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    val curPrice = extractCurrentPrice(v.currentPrice, v.oneLiner)
                                    Column(
                                        modifier = Modifier.padding(8.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Row(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text(
                                                text = v.symbol,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF0F172A),
                                            )
                                            if (curPrice.isNotBlank()) {
                                                Surface(
                                                    shape = RoundedCornerShape(999.dp),
                                                    color = Color(0xFFE0F2FE),
                                                    border = BorderStroke(1.dp, Color(0xFFBAE6FD)),
                                                ) {
                                                    Text(
                                                        text = "💵 $curPrice",
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        color = Color(0xFF0369A1),
                                                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp),
                                                    )
                                                }
                                            }
                                        }
                                        if (v.oneLiner.isNotBlank()) {
                                            Text(
                                                text = v.oneLiner,
                                                fontSize = 11.sp,
                                                color = Color(0xFF475569),
                                            )
                                        }
                                        ScoreBreakdownView(
                                            score = v.score,
                                            breakdown = v.scoreBreakdown,
                                            gates = v.gates,
                                            priceZone = v.priceZone,
                                            priceDiffPct = v.priceDiffPct,
                                            targetBuyUpper = v.targetBuyUpper,
                                            technicalSignals = v.technicalSignals,
                                            actionSuggestion = v.actionSuggestion,
                                            scheduleEarly = v.scheduleEarly,
                                            nextStepNotifyDate = v.nextStepNotifyDate,
                                            recentBuyCooldown = v.recentBuyCooldown,
                                            lastBuyDate = v.lastBuyDate,
                                            daysSinceLastBuy = v.daysSinceLastBuy,
                                            verdict = v.verdict,
                                            gateBlocked = v.gateBlocked,
                                            gateReasons = v.gateReasons,
                                            fearBypass = v.fearBypass,
                                            fearBypassReason = v.fearBypassReason,
                                            onOpenGuide = onOpenGuide,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                selectedVerdict?.let { v ->
                    val meta = verdictUiMeta(v.verdict)
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = meta.bgColor.copy(alpha = 0.65f),
                        border = BorderStroke(1.dp, meta.borderColor),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 8.dp),
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = "${v.symbol} — ${meta.actionHeadline}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = meta.fgColor,
                            )
                            if (v.oneLiner.isNotBlank()) {
                                Text(
                                    text = v.oneLiner,
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                            }
                            ScoreBreakdownView(
                                score = v.score,
                                breakdown = v.scoreBreakdown,
                                gates = v.gates,
                                priceZone = v.priceZone,
                                priceDiffPct = v.priceDiffPct,
                                targetBuyUpper = v.targetBuyUpper,
                                technicalSignals = v.technicalSignals,
                                actionSuggestion = v.actionSuggestion,
                                scheduleEarly = v.scheduleEarly,
                                nextStepNotifyDate = v.nextStepNotifyDate,
                                recentBuyCooldown = v.recentBuyCooldown,
                                lastBuyDate = v.lastBuyDate,
                                daysSinceLastBuy = v.daysSinceLastBuy,
                                verdict = v.verdict,
                                gateBlocked = v.gateBlocked,
                                gateReasons = v.gateReasons,
                                fearBypass = v.fearBypass,
                                fearBypassReason = v.fearBypassReason,
                                onOpenGuide = onOpenGuide,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }

            val sellAlerts = remember(report.verdicts) {
                report.verdicts.filter { it.verdict.equals("SELL", ignoreCase = true) }
            }
            if (sellAlerts.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFFEF2F2),
                    border = BorderStroke(2.dp, Color(0xFFEF4444)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 10.dp),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = "🚨 撤退売り推奨（SELL）— シナリオ想定外・前提崩壊アラート",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B),
                        )
                        sellAlerts.forEach { s ->
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = Color.White,
                                border = BorderStroke(1.dp, Color(0xFFFCA5A5)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(
                                    modifier = Modifier.padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text(
                                        text = if (s.currentPrice.isNotBlank()) "${s.symbol} (${s.currentPrice})" else s.symbol,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFF991B1B),
                                    )
                                    if (s.oneLiner.isNotBlank()) {
                                        Text(
                                            text = s.oneLiner,
                                            fontSize = 11.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            val dropProposals = remember(report.verdicts, activeSymbols) {
                report.verdicts.filter {
                    it.verdict.equals("DROP", ignoreCase = true) &&
                        !it.status.equals("HOLDING", ignoreCase = true) &&
                        activeSymbols.contains(it.symbol.uppercase())
                }
            }
            if (dropProposals.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFFEF2F2),
                    border = BorderStroke(1.dp, Color(0xFFFECACA)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 10.dp),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = "📦 AI Watch 除外提案（前提崩壊・セクター逆風 / 最終判断は人間）",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF991B1B),
                        )
                        dropProposals.forEach { p ->
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = Color.White,
                                border = BorderStroke(1.dp, Color(0xFFFCA5A5)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(
                                    modifier = Modifier.padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(
                                        text = p.symbol,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFF991B1B),
                                    )
                                    if (p.oneLiner.isNotBlank()) {
                                        Text(
                                            text = p.oneLiner,
                                            fontSize = 11.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Surface(
                                            onClick = { onArchiveSymbol(p.symbol) },
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color(0xFFF1F5F9),
                                            border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                                        ) {
                                            Text(
                                                text = "📦 見送りにする",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF334155),
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                            )
                                        }
                                        Surface(
                                            onClick = { onRequestDeleteSymbol(p.symbol) },
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color(0xFFDC2626),
                                        ) {
                                            Text(
                                                text = "🗑️ 削除する",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color.White,
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (report.newWatchCandidates.isNotEmpty()) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFF8FAFC),
                    border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 10.dp),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text(
                            text = "🔭 地合い＆セクター連動：次期 Watch 候補（チェックで登録／解除）",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF1E3A8A),
                        )
                        Text(
                            text = "チェックすると分割購入計画付きで「👀 注目中 (Watch)」へ自動追加され、毎朝 08:17 の AI 診断・08:30 リマインド通知の対象になります。",
                            fontSize = 11.sp,
                            lineHeight = 15.sp,
                            color = Color(0xFF475569),
                        )
                        report.newWatchCandidates.forEach { cand ->
                            val symUpper = cand.symbol.trim().uppercase()
                            val isHolding = holdingSymbols.contains(symUpper)
                            val isActive = activeSymbols.contains(symUpper)
                            val clipboard = LocalClipboardManager.current
                            val uriHandler = LocalUriHandler.current
                            val context = LocalContext.current
                            var showPrompt by remember(report.id, cand.symbol) { mutableStateOf(false) }
                            val geminiPrompt = remember(cand, report.date) {
                                buildWatchCandidateGeminiPrompt(cand, report.date)
                            }
                            Surface(
                                shape = RoundedCornerShape(6.dp),
                                color = if (isActive) Color(0xFFEFF6FF) else Color.White,
                                border = BorderStroke(1.dp, if (isActive) Color(0xFF93C5FD) else Color(0xFFE2E8F0)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp)) {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable(enabled = !isHolding) {
                                                val next = !isActive
                                                onToggleWatchCandidate(cand, next)
                                                Toast.makeText(
                                                    context,
                                                    if (next) {
                                                        "${cand.symbol} を Watch 登録しました（投資シナリオタブで確認可能・毎朝 AI 診断対象）"
                                                    } else {
                                                        "${cand.symbol} の Watch 登録を解除しました"
                                                    },
                                                    Toast.LENGTH_SHORT,
                                                ).show()
                                            },
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Checkbox(
                                            checked = isActive,
                                            enabled = !isHolding,
                                            onCheckedChange = { checked ->
                                                onToggleWatchCandidate(cand, checked)
                                                Toast.makeText(
                                                    context,
                                                    if (checked) {
                                                        "${cand.symbol} を Watch 登録しました（投資シナリオタブで確認可能・毎朝 AI 診断対象）"
                                                    } else {
                                                        "${cand.symbol} の Watch 登録を解除しました"
                                                    },
                                                    Toast.LENGTH_SHORT,
                                                ).show()
                                            },
                                        )
                                        Column(modifier = Modifier.weight(1f)) {
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically,
                                            ) {
                                                Text(
                                                    text = "${cand.name} (${cand.symbol}:${cand.market})",
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    modifier = Modifier.weight(1f),
                                                )
                                                Spacer(Modifier.size(4.dp))
                                                Surface(
                                                    shape = RoundedCornerShape(999.dp),
                                                    color = when {
                                                        isHolding -> Color(0xFFDCFCE7)
                                                        isActive -> Color(0xFFDBEAFE)
                                                        else -> Color(0xFFF1F5F9)
                                                    },
                                                ) {
                                                    Text(
                                                        text = when {
                                                            isHolding -> "💼 保有中"
                                                            isActive -> "👀 Watch中"
                                                            else -> "未登録"
                                                        },
                                                        fontSize = 10.sp,
                                                        fontWeight = FontWeight.Bold,
                                                        color = when {
                                                            isHolding -> Color(0xFF166534)
                                                            isActive -> Color(0xFF1D4ED8)
                                                            else -> Color(0xFF64748B)
                                                        },
                                                        modifier = Modifier.padding(horizontal = 7.dp, vertical = 2.dp),
                                                    )
                                                }
                                            }
                                            if (cand.targetHorizon.isNotBlank()) {
                                                Text(
                                                    text = cand.targetHorizon,
                                                    fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.primary,
                                                )
                                            }
                                            if (cand.targetPrice.isNotBlank()) {
                                                Text(
                                                    text = "🎯 目標株価: ${cand.targetPrice}",
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Color(0xFF15803D),
                                                )
                                            }
                                            if (cand.growthScenario.isNotBlank()) {
                                                Text(
                                                    text = "📈 成長シナリオ: ${cand.growthScenario}",
                                                    fontSize = 11.sp,
                                                    color = Color(0xFF14532D),
                                                )
                                            }
                                            if (cand.reason.isNotBlank()) {
                                                Text(
                                                    text = cand.reason,
                                                    fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                        }
                                    }

                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(start = 10.dp, top = 6.dp)
                                            .horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color(0xFFEEF2FF),
                                            border = BorderStroke(1.dp, Color(0xFFC7D2FE)),
                                            modifier = Modifier.clickable {
                                                clipboard.setText(AnnotatedString(geminiPrompt))
                                                Toast.makeText(
                                                    context,
                                                    "質問内容をコピーしました。Gemini に貼り付けてください。",
                                                    Toast.LENGTH_SHORT,
                                                ).show()
                                                uriHandler.openUri(GEMINI_WEB_APP_URL)
                                            },
                                        ) {
                                            Text(
                                                text = "✨ コピーして Gemini を開く ↗",
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF4F46E5),
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                            )
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color(0xFFF8FAFC),
                                            border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                                            modifier = Modifier.clickable {
                                                clipboard.setText(AnnotatedString(geminiPrompt))
                                                Toast.makeText(context, "質問内容をコピーしました", Toast.LENGTH_SHORT).show()
                                            },
                                        ) {
                                            Text(
                                                text = "📋 コピー",
                                                fontSize = 11.sp,
                                                color = Color(0xFF334155),
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                            )
                                        }
                                        Surface(
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color.White,
                                            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                                            modifier = Modifier.clickable { showPrompt = !showPrompt },
                                        ) {
                                            Text(
                                                text = if (showPrompt) "▲ 質問を閉じる" else "📝 質問内容を見る",
                                                fontSize = 11.sp,
                                                color = Color(0xFF475569),
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                            )
                                        }
                                    }

                                    AnimatedVisibility(visible = showPrompt) {
                                        Surface(
                                            shape = RoundedCornerShape(6.dp),
                                            color = Color(0xFFF8FAFC),
                                            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(start = 10.dp, top = 6.dp),
                                        ) {
                                            Text(
                                                text = geminiPrompt,
                                                fontSize = 11.sp,
                                                lineHeight = 16.sp,
                                                color = Color(0xFF1E293B),
                                                modifier = Modifier.padding(8.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            AnimatedVisibility(visible = expanded) {
                Column(modifier = Modifier.padding(top = 12.dp)) {
                    HorizontalDivider()
                    Spacer(Modifier.height(10.dp))
                    MarkdownText(markdown = report.content)
                }
            }
        }
    }
}

@Composable
private fun AutomationControlCard(
    settings: StockAutomationSettings,
    usage: GeminiMonthlyUsage,
    onToggleAutomation: (Boolean) -> Unit,
    onUpdateBudgetJpy: (Long) -> Unit,
) {
    val currentJpy = (usage.estimatedCostUsd * usage.usdToJpyRate).roundToLong()
    val budgetJpy = settings.monthlyBudgetJpy
    val isOverBudget = budgetJpy > 0 && currentJpy >= budgetJpy

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (settings.enabled && !isOverBudget) {
                Color(0xFFF0FDF4)
            } else {
                if (!settings.enabled) Color(0xFFEFF6FF) else Color(0xFFFEF2F2)
            },
        ),
        border = BorderStroke(
            1.dp,
            when {
                !settings.enabled -> Color(0xFFBFDBFE)
                !isOverBudget -> Color(0xFFBBF7D0)
                else -> Color(0xFFFECACA)
            },
        ),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (!settings.enabled) {
                            "💻 ローカル運用中（Cloud停止）"
                        } else if (isOverBudget) {
                            "🛑 Cloud自動分析：月額上限により停止中"
                        } else {
                            "☁️ Cloud自動分析：稼働中"
                        },
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = when {
                            !settings.enabled -> Color(0xFF1E40AF)
                            !isOverBudget -> Color(0xFF166534)
                            else -> Color(0xFF991B1B)
                        },
                    )
                    Text(
                        text = "平日08:17 判定 / 毎週月曜08:43 セクター＆候補",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(
                    checked = settings.enabled,
                    onCheckedChange = onToggleAutomation,
                )
            }

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        text = "今月 (${usage.month}) Cloud API: ${GeminiUsageTracker.formatCostJpy(usage.estimatedCostUsd, usage.usdToJpyRate)} (${GeminiUsageTracker.formatCostUsd(usage.estimatedCostUsd)})",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = if (budgetJpy > 0) "上限: ¥$budgetJpy" else "上限なし",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (budgetJpy > 0) {
                    val progress = (currentJpy.toFloat() / budgetJpy.toFloat()).coerceIn(0f, 1f)
                    LinearProgressIndicator(
                        progress = { progress },
                        modifier = Modifier.fillMaxWidth(),
                        color = if (progress >= 0.9f) Color(0xFFDC2626) else Color(0xFF2563EB),
                    )
                }
                if (usage.batchRequests > 0) {
                    Text(
                        text = "うち定期バッチ: ${GeminiUsageTracker.formatCostJpy(usage.batchCostUsd, usage.usdToJpyRate)} (${usage.batchRequests}コール)",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("自動停止上限:", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                listOf(
                    500L to "¥500",
                    1000L to "¥1,000",
                    2000L to "¥2,000",
                    0L to "解除",
                ).forEach { (cap, label) ->
                    FilterChip(
                        selected = budgetJpy == cap,
                        onClick = { onUpdateBudgetJpy(cap) },
                        label = { Text(label, fontSize = 11.sp) },
                    )
                }
            }
        }
    }
}

private const val GEMINI_WEB_APP_URL = "https://gemini.google.com/app"

private fun buildWatchCandidateGeminiPrompt(cand: NewWatchCandidate, reportDate: String): String {
    val ticker = "${cand.symbol}:${cand.market}"
    return buildString {
        appendLine("以下の Watch 候補銘柄について、中長期投資（3〜6ヶ月〜2〜3年・押し目分割買い）の観点で深掘り調査をしてください。")
        appendLine()
        appendLine("【対象銘柄】")
        appendLine("${cand.name} ($ticker)")
        if (reportDate.isNotBlank()) {
            appendLine("【レポート日付】$reportDate")
        }
        if (cand.targetHorizon.isNotBlank()) {
            appendLine("【AI 提示の狙い目・スパン】${cand.targetHorizon}")
        }
        if (cand.targetPrice.isNotBlank()) {
            appendLine("【AI 提示の目標株価】${cand.targetPrice}")
        }
        if (cand.growthScenario.isNotBlank()) {
            appendLine("【AI 提示の成長シナリオ】${cand.growthScenario}")
        }
        if (cand.reason.isNotBlank()) {
            appendLine("【AI 提案理由】${cand.reason}")
        }
        appendLine()
        appendLine("【確認したいこと】")
        appendLine("1. 事業競争力（モート）・直近決算の業績トレンドと、今後2〜3年で何がどう伸びるか（具体的な成長シナリオ）")
        appendLine("2. 現在の株価バリュエーション、中長期の目標株価（アップサイド%）と狙い目価格帯（${cand.targetHorizon.ifBlank { "中長期目線" }}）の妥当性")
        appendLine("3. 最大の下振れリスク・反証シナリオ（何が起きたら投資前提が崩れるか）")
        appendLine("4. 分割エントリーするなら何の指標・イベント（決算・金利・需給）を見て何回に分けて買うべきか")
        append("5. 今すぐ Watch 登録すべきか、見送り（または既存 Watch との比較で優先度）をどう判断するか")
    }
}

@Composable
private fun ReportOverviewSummaryCard(overview: ReportOverview) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = Color(0xFFF8FAFC),
        border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
        modifier = Modifier
            .fillMaxWidth()
            .padding(top = 10.dp),
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = "🌐 全体状況サマリー",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = Color(0xFF0F172A),
            )
            overview.stance?.let { stance ->
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = Color(0xFFE0F2FE),
                    border = BorderStroke(1.dp, Color(0xFFBAE6FD)),
                ) {
                    Text(
                        text = stance,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0369A1),
                        modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                    )
                }
            }
            if (overview.metrics.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    overview.metrics.forEach { m ->
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
                        ) {
                            Text(
                                text = buildString {
                                    append("${m.label}: ${m.value}")
                                    if (m.trend.isNotBlank()) append(" (${m.trend})")
                                },
                                fontSize = 12.5.sp,
                                color = Color(0xFF1E293B),
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                            )
                        }
                    }
                }
            }
            if (overview.sectors.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("セクター:", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Color(0xFF475569))
                    overview.sectors.forEach { s ->
                        val style = sectorChipStyle(s.tone)
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = style.bg,
                            border = BorderStroke(1.dp, style.border),
                        ) {
                            Text(
                                text = "${style.icon} ${s.sector}: ${s.rating}",
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = style.fg,
                                modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                            )
                        }
                    }
                }
            }
            if (overview.highlights.isNotEmpty()) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    overview.highlights.forEach { h ->
                        Text(
                            text = "• $h",
                            fontSize = 14.sp,
                            lineHeight = 21.sp,
                            color = Color(0xFF1E293B),
                        )
                    }
                }
            }
            if (overview.reviews.isNotEmpty()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("検証:", fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = Color(0xFF475569))
                    overview.reviews.forEach { rv ->
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                        ) {
                            Text(
                                text = "${rv.symbol} ${rv.outcome}",
                                fontSize = 12.5.sp,
                                color = Color(0xFF334155),
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

private data class SectorChipStyle(
    val bg: Color,
    val fg: Color,
    val border: Color,
    val icon: String,
)

private fun sectorChipStyle(tone: SectorTone): SectorChipStyle = when (tone) {
    SectorTone.STRONG -> SectorChipStyle(Color(0xFFDCFCE7), Color(0xFF166534), Color(0xFF86EFAC), "🟢")
    SectorTone.POSITIVE -> SectorChipStyle(Color(0xFFDBEAFE), Color(0xFF1E40AF), Color(0xFF93C5FD), "🔵")
    SectorTone.CAUTION -> SectorChipStyle(Color(0xFFFEE2E2), Color(0xFF991B1B), Color(0xFFFCA5A5), "🔴")
    SectorTone.NEUTRAL -> SectorChipStyle(Color(0xFFF1F5F9), Color(0xFF475569), Color(0xFFCBD5E1), "⚪")
}

private fun splitLabelAndBody(raw: String): Pair<String, String> {
    val cleaned = raw.trim().replaceFirst(Regex("^[-・•\\s]+"), "").trim()
    val idx = cleaned.indexOfFirst { it == '：' || it == ':' }
    return if (idx in 1..42) {
        cleaned.substring(0, idx).trim() to cleaned.substring(idx + 1).trim()
    } else {
        cleaned to ""
    }
}

@Composable
private fun ChannelBriefsCard(briefs: List<StockChannelBrief>) {
    var expanded by remember { mutableStateOf(false) }
    val uriHandler = LocalUriHandler.current

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = Color.White,
        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            Surface(
                onClick = { expanded = !expanded },
                color = Color(0xFFF8FAFC),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "📺 取り込み済みの後田さん動画要約（最新 ${briefs.size}本）",
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF0F172A),
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = if (expanded) "▲ 閉じる" else "▼ 開く",
                        fontSize = 12.sp,
                        color = Color(0xFF64748B),
                        fontWeight = FontWeight.Medium,
                    )
                }
            }

            if (expanded) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    briefs.forEach { b ->
                        val hasTranscript = b.transcriptChars > 0 || b.sourceKind == "local_transcript_gemini_cli"
                        val pubDate = b.published.ifBlank { b.updatedAt }.take(10)
                        val summaryLines = b.summary
                            .lines()
                            .map { it.trim() }
                            .filter { it.isNotEmpty() }

                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = Color.White,
                            border = BorderStroke(1.dp, Color(0xFFCBD5E1)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    text = if (b.url.isNotBlank()) "${b.title} ↗" else b.title,
                                    fontSize = 14.sp,
                                    lineHeight = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (b.url.isNotBlank()) Color(0xFF1D4ED8) else Color(0xFF0F172A),
                                    modifier = if (b.url.isNotBlank()) {
                                        Modifier.clickable { runCatching { uriHandler.openUri(b.url) } }
                                    } else {
                                        Modifier
                                    },
                                )

                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    if (pubDate.isNotBlank()) {
                                        Text(
                                            text = pubDate,
                                            fontSize = 11.5.sp,
                                            color = Color(0xFF64748B),
                                        )
                                    }
                                    if (b.marketMood.isNotBlank()) {
                                        Surface(
                                            shape = RoundedCornerShape(999.dp),
                                            color = Color(0xFFEFF6FF),
                                        ) {
                                            Text(
                                                text = "地合い: ${b.marketMood}",
                                                fontSize = 11.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = Color(0xFF1E40AF),
                                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                            )
                                        }
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(999.dp),
                                        color = if (hasTranscript) Color(0xFFDCFCE7) else Color(0xFFFEF3C7),
                                    ) {
                                        Text(
                                            text = if (hasTranscript) {
                                                "📝 フル字幕 (${"%,d".format(b.transcriptChars)}字)"
                                            } else {
                                                "⏳ タイトルのみ"
                                            },
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = if (hasTranscript) Color(0xFF166534) else Color(0xFF92400E),
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
                                        )
                                    }
                                }

                                if (b.positiveThemesOrStocks.isNotEmpty()) {
                                    BriefBulletSection(
                                        title = "✅ 前向き評価・追い風（${b.positiveThemesOrStocks.size}件）",
                                        items = b.positiveThemesOrStocks,
                                        bg = Color(0xFFF0FDF4),
                                        border = Color(0xFFBBF7D0),
                                        titleColor = Color(0xFF166534),
                                        headColor = Color(0xFF14532D),
                                    )
                                }

                                if (b.cautionOrAvoidStocks.isNotEmpty()) {
                                    BriefBulletSection(
                                        title = "⚠️ 非推奨・ボラ大・警戒（${b.cautionOrAvoidStocks.size}件）",
                                        items = b.cautionOrAvoidStocks,
                                        bg = Color(0xFFFEF2F2),
                                        border = Color(0xFFFECACA),
                                        titleColor = Color(0xFF991B1B),
                                        headColor = Color(0xFF991B1B),
                                    )
                                }

                                if (summaryLines.isNotEmpty()) {
                                    BriefBulletSection(
                                        title = "📝 要点サマリー",
                                        items = summaryLines,
                                        bg = Color(0xFFF8FAFC),
                                        border = Color(0xFFE2E8F0),
                                        titleColor = Color(0xFF334155),
                                        headColor = Color(0xFF0F172A),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BriefBulletSection(
    title: String,
    items: List<String>,
    bg: Color,
    border: Color,
    titleColor: Color,
    headColor: Color,
) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = bg,
        border = BorderStroke(1.dp, border),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = title,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                color = titleColor,
            )
            items.forEach { raw ->
                val (head, body) = splitLabelAndBody(raw)
                Text(
                    text = buildAnnotatedString {
                        append("• ")
                        if (body.isNotEmpty()) {
                            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = headColor)) {
                                append(head)
                            }
                            append("：$body")
                        } else {
                            append(head)
                        }
                    },
                    fontSize = 13.5.sp,
                    lineHeight = 20.sp,
                    color = Color(0xFF1E293B),
                )
            }
        }
    }
}
