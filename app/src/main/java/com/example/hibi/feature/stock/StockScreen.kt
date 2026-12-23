package com.example.hibi.feature.stock

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SecondaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.hibi.data.GeminiMonthlyUsage
import com.example.hibi.data.GeminiUsageTracker
import com.example.hibi.data.StockScenario
import com.example.hibi.ui.components.GeminiCostBanner

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StockScreen(
    modifier: Modifier = Modifier,
    vm: StockViewModel = viewModel(),
) {
    val scenarios by vm.scenarios.collectAsStateWithLifecycle()
    val knowledgeList by vm.knowledgeList.collectAsStateWithLifecycle()
    val reports by vm.reports.collectAsStateWithLifecycle()
    val trades by vm.trades.collectAsStateWithLifecycle()
    val automationSettings by vm.automationSettings.collectAsStateWithLifecycle()
    val activeRealtimeRequests by vm.activeRealtimeRequests.collectAsStateWithLifecycle()
    val realtimeRequestErrors by vm.realtimeRequestErrors.collectAsStateWithLifecycle()
    val channelBriefs by vm.channelBriefs.collectAsStateWithLifecycle()
    val currentUsage by GeminiUsageTracker.observeCurrentMonth()
        .collectAsStateWithLifecycle(initialValue = GeminiMonthlyUsage())
    val geminiApiKey by vm.geminiApiKey.collectAsStateWithLifecycle()
    val chatMessages by vm.chatMessages.collectAsStateWithLifecycle()
    val isChatLoading by vm.isChatLoading.collectAsStateWithLifecycle()
    val dynamicSuggestions by vm.dynamicSuggestions.collectAsStateWithLifecycle()

    var activeSubTab by remember { mutableIntStateOf(0) }
    var activeConsultScenario by remember { mutableStateOf<StockScenario?>(null) }
    var showApiKeyDialog by remember { mutableStateOf(false) }

    if (activeConsultScenario != null) {
        val scenario = activeConsultScenario!!
        BackHandler { activeConsultScenario = null }

        StockConsultationView(
            modifier = modifier,
            scenario = scenario,
            messages = chatMessages,
            suggestions = dynamicSuggestions,
            isLoading = isChatLoading,
            onSendMessage = { q -> vm.sendConsultation(scenario, q) },
            onClose = { activeConsultScenario = null },
        )
    } else {
        Column(modifier = modifier.fillMaxSize()) {
            SecondaryScrollableTabRow(selectedTabIndex = activeSubTab, edgePadding = 8.dp) {
                listOf(
                    "📊 シナリオ (${scenarios.size})",
                    "🧾 約定 (${trades.size})",
                    "📚 ナレッジ (${knowledgeList.size})",
                    "🤖 レポート (${reports.size})",
                    "📖 見方",
                ).forEachIndexed { idx, label ->
                    Tab(
                        selected = activeSubTab == idx,
                        onClick = { activeSubTab = idx },
                        text = {
                            Text(
                                text = label,
                                maxLines = 1,
                                softWrap = false,
                                overflow = TextOverflow.Ellipsis,
                                fontSize = 11.sp,
                            )
                        },
                    )
                }
            }

            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                when (activeSubTab) {
                    0 -> {
                        if (scenarios.isEmpty()) {
                            EmptyStockView()
                        } else {
                            var statusFilter by remember { mutableStateOf("ALL") }
                            var marketFilter by remember { mutableStateOf("ALL") }
                            var searchQuery by remember { mutableStateOf("") }
                            val isJpStock: (StockScenario) -> Boolean = { sc ->
                                val m = sc.market.trim().uppercase()
                                val s = sc.symbol.trim().uppercase()
                                m == "TYO" || m == "JP" || Regex("^\\d{3,4}[A-Z]?$").matches(s)
                            }
                            val usCount = scenarios.count { !isJpStock(it) }
                            val jpCount = scenarios.count { isJpStock(it) }
                            val fullBuyCount = scenarios.count { it.isFullBuyOpportunity }
                            val buyOpportunityCount = scenarios.count { it.isBuyOpportunity }
                            val holdingCount = scenarios.count { it.effectiveStatus == "HOLDING" }
                            val watchCount = scenarios.count { it.effectiveStatus == "WATCH" }
                            val archivedCount = scenarios.count { it.effectiveStatus == "ARCHIVED" }
                            val visibleScenarios = remember(scenarios, statusFilter, marketFilter, searchQuery) {
                                val order = mapOf("HOLDING" to 0, "WATCH" to 1, "ARCHIVED" to 2)
                                val q = searchQuery.trim().lowercase()
                                val base = scenarios.filter { sc ->
                                    val isJp = isJpStock(sc)
                                    val marketOk = when (marketFilter) {
                                        "JP" -> isJp
                                        "US" -> !isJp
                                        else -> true
                                    }
                                    val queryOk = if (q.isEmpty()) {
                                        true
                                    } else {
                                        "${sc.symbol} ${sc.name} ${sc.market} ${sc.summary} ${sc.growthScenario}"
                                            .lowercase()
                                            .contains(q)
                                    }
                                    marketOk && queryOk
                                }
                                when (statusFilter) {
                                    "ALL" -> base.sortedBy { order[it.effectiveStatus] ?: 9 }
                                    "FULL_BUY" -> base
                                        .filter { it.isFullBuyOpportunity }
                                        .sortedByDescending { it.latestScore ?: -1 }
                                    "BUY_OPPORTUNITY" -> base
                                        .filter { it.isBuyOpportunity }
                                        .sortedByDescending { it.latestScore ?: -1 }
                                    else -> base.filter { it.effectiveStatus == statusFilter }
                                }
                            }

                            LazyColumn(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .padding(horizontal = 16.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                item {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        GeminiCostBanner(modifier = Modifier.weight(1f, fill = false))
                                        Spacer(Modifier.width(6.dp))
                                        TextButton(onClick = { showApiKeyDialog = true }) {
                                            Icon(Icons.Filled.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text(
                                                text = if (geminiApiKey.isNullOrBlank()) "キー設定" else "キー変更",
                                                maxLines = 1,
                                                softWrap = false,
                                                fontSize = 12.sp,
                                            )
                                        }
                                    }
                                }

                                item {
                                    OutlinedTextField(
                                        value = searchQuery,
                                        onValueChange = { searchQuery = it },
                                        placeholder = { Text("銘柄名・ティッカーで検索...", fontSize = 13.sp) },
                                        leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                                        trailingIcon = {
                                            if (searchQuery.isNotEmpty()) {
                                                IconButton(onClick = { searchQuery = "" }) {
                                                    Icon(Icons.Filled.Close, contentDescription = "クリア", modifier = Modifier.size(18.dp))
                                                }
                                            }
                                        },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }

                                item {
                                    Row(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        listOf(
                                            "ALL" to "全市場 (${scenarios.size})",
                                            "US" to "🇺🇸 米国 ($usCount)",
                                            "JP" to "🇯🇵 日本 ($jpCount)",
                                        ).forEach { (id, label) ->
                                            FilterChip(
                                                selected = marketFilter == id,
                                                onClick = { marketFilter = if (marketFilter == id && id != "ALL") "ALL" else id },
                                                label = { Text(label, fontSize = 12.sp) },
                                            )
                                        }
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
                                            "ALL" to "すべて (${scenarios.size})",
                                            "FULL_BUY" to "🚀 本買い70+ ($fullBuyCount)",
                                            "BUY_OPPORTUNITY" to "🌱 購入好機60+ ($buyOpportunityCount)",
                                            "HOLDING" to "💼 保有中 ($holdingCount)",
                                            "WATCH" to "👀 注目・様子見 ($watchCount)",
                                            "ARCHIVED" to "📦 見送り ($archivedCount)",
                                        ).forEach { (id, label) ->
                                            FilterChip(
                                                selected = statusFilter == id,
                                                onClick = { statusFilter = if (statusFilter == id && id != "ALL") "ALL" else id },
                                                label = { Text(label, fontSize = 12.sp) },
                                            )
                                        }
                                    }
                                }

                                items(visibleScenarios, key = { it.id }) { scenario ->
                                    val symKey = scenario.symbol.trim().uppercase()
                                    val rtStatus = activeRealtimeRequests[symKey]
                                    val rtError = realtimeRequestErrors[symKey]
                                    StockScenarioCard(
                                        scenario = scenario,
                                        realtimeRequestStatus = rtStatus,
                                        realtimeRequestError = rtError,
                                        onRequestRealtimeAnalysis = {
                                            vm.requestRealtimeAnalysis(scenario.id, scenario.symbol)
                                        },
                                        onToggleStep = { stepNumber -> vm.toggleStepDone(scenario.id, stepNumber) },
                                        onUpdatePlan = { targetPrice, growthScenario, steps ->
                                            vm.updateScenarioPlan(scenario.id, targetPrice, growthScenario, steps)
                                        },
                                        onUpdateStatus = { next -> vm.updateScenarioStatus(scenario.id, next) },
                                        onUpdateHoldingDetails = { qty, avg, note ->
                                            vm.updateHoldingDetails(scenario.id, qty, avg, note)
                                        },
                                        onUpdateGeminiUrl = { url -> vm.updateGeminiShareUrl(scenario.id, url) },
                                        onDeleteScenario = { vm.deleteScenario(scenario.id) },
                                        onOpenGuide = { activeSubTab = 4 },
                                        onStartConsultation = {
                                            if (geminiApiKey.isNullOrBlank()) {
                                                showApiKeyDialog = true
                                            } else {
                                                vm.clearChat()
                                                activeConsultScenario = scenario
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }

                    1 -> StockPurchaseHistoryView(trades = trades, scenarios = scenarios)

                    2 -> StockKnowledgeView(
                        knowledgeList = knowledgeList,
                        onSave = vm::saveKnowledge,
                        onTogglePin = vm::toggleKnowledgePin,
                        onDelete = vm::deleteKnowledge,
                    )

                    3 -> {
                        val activeSymbols = remember(scenarios) {
                            scenarios
                                .filter { it.effectiveStatus != "ARCHIVED" }
                                .map { it.symbol.uppercase() }
                                .toSet()
                        }
                        val holdingSymbols = remember(scenarios) {
                            scenarios
                                .filter { it.effectiveStatus == "HOLDING" }
                                .map { it.symbol.uppercase() }
                                .toSet()
                        }
                        val watchSymbols = remember(scenarios) {
                            scenarios
                                .filter { it.effectiveStatus == "WATCH" }
                                .map { it.symbol.uppercase() }
                                .toSet()
                        }
                        StockReportsView(
                            reports = reports,
                            channelBriefs = channelBriefs,
                            activeSymbols = activeSymbols,
                            holdingSymbols = holdingSymbols,
                            watchSymbols = watchSymbols,
                            automationSettings = automationSettings,
                            currentUsage = currentUsage,
                            onToggleAutomation = vm::setAutomationEnabled,
                            onUpdateBudgetJpy = vm::setMonthlyBudgetJpy,
                            onToggleWatchCandidate = vm::toggleWatchCandidate,
                            onArchiveSymbol = vm::archiveBySymbol,
                            onDeleteSymbol = vm::deleteBySymbol,
                            onDelete = vm::deleteReport,
                            onOpenGuide = { activeSubTab = 4 },
                        )
                    }

                    4 -> StockGuideView(
                        onOpenScenarios = { activeSubTab = 0 },
                        onOpenReports = { activeSubTab = 3 },
                    )
                }

                if (showApiKeyDialog) {
                    ApiKeyInputDialog(
                        currentKey = geminiApiKey ?: "",
                        onSave = { key ->
                            vm.saveApiKey(key)
                            showApiKeyDialog = false
                        },
                        onDismiss = { showApiKeyDialog = false },
                    )
                }
            }
        }
    }
}
