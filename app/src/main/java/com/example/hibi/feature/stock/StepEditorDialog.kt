package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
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
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.hibi.data.BuyStep
import com.example.hibi.data.StockScenario
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private fun todayIsoDate(): String =
    LocalDate.now().format(DateTimeFormatter.ISO_LOCAL_DATE)

internal data class ParsedPlanFromJson(
    val steps: List<BuyStep>,
    val targetPrice: String? = null,
    val growthScenario: String? = null,
)

internal fun parsePlanFromGeminiJson(raw: String): Result<ParsedPlanFromJson> = runCatching {
    val trimmed = raw.trim()
    require(trimmed.isNotEmpty()) { "JSONが空です" }

    val fenceRegex = Regex("```(?:json)?\\s*([\\s\\S]*?)\\s*```", RegexOption.IGNORE_CASE)
    var jsonText = fenceRegex.find(trimmed)?.groupValues?.getOrNull(1)?.trim() ?: trimmed

    if (!jsonText.startsWith("[") && !jsonText.startsWith("{")) {
        val firstBrace = jsonText.indexOf('{')
        val firstBracket = jsonText.indexOf('[')
        val start = listOf(firstBrace, firstBracket).filter { it >= 0 }.minOrNull() ?: -1
        if (start >= 0) {
            val endChar = if (jsonText[start] == '[') ']' else '}'
            val end = jsonText.lastIndexOf(endChar)
            if (end > start) {
                jsonText = jsonText.substring(start, end + 1)
            }
        }
    }

    // Strip trailing commas before } or ]
    jsonText = jsonText.replace(Regex(",\\s*([}\\]])"), "$1")

    var targetPrice: String? = null
    var growthScenario: String? = null
    val arr: JSONArray? = when {
        jsonText.startsWith("[") -> JSONArray(jsonText)
        else -> {
            val obj = JSONObject(jsonText)
            targetPrice = obj.optString("targetPrice", "").trim().takeIf { it.isNotEmpty() }
            growthScenario = obj.optString("growthScenario", "").trim().takeIf { it.isNotEmpty() }
            obj.optJSONArray("steps")
        }
    }

    val parsedSteps = buildList {
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                add(
                    BuyStep(
                        step = size + 1,
                        period = item.optString("period", "").trim(),
                        notifyDate = item.optString("notifyDate", "").trim(),
                        ratio = item.optString("ratio", "").trim().ifEmpty { "-" },
                        aim = item.optString("aim", "").trim(),
                        condition = item.optString("condition", "").trim(),
                        isNotified = item.optBoolean("isNotified", false),
                        isDone = item.optBoolean("isDone", false),
                    )
                )
            }
        }
    }

    require(parsedSteps.isNotEmpty() || targetPrice != null || growthScenario != null) {
        "有効な steps・targetPrice・growthScenario が見つかりませんでした"
    }

    ParsedPlanFromJson(
        steps = parsedSteps,
        targetPrice = targetPrice,
        growthScenario = growthScenario,
    )
}

internal fun buildGeminiStepsPrompt(scenario: StockScenario, currentSteps: List<BuyStep>): String {
    val today = todayIsoDate()
    fun toJsonArray(list: List<BuyStep>): JSONArray = JSONArray().apply {
        list.forEach { s ->
            put(
                JSONObject().apply {
                    put("step", s.step)
                    put("period", s.period)
                    put("notifyDate", s.notifyDate)
                    put("ratio", s.ratio)
                    put("aim", s.aim)
                    put("condition", s.condition)
                    put("isDone", s.isDone)
                }
            )
        }
    }

    val doneSteps = currentSteps.filter { it.isDone }
    val pendingSteps = currentSteps.filter { !it.isDone }
    val donePct = doneSteps.sumOf { s ->
        Regex("(\\d+(?:\\.\\d+)?)").find(s.ratio)?.groupValues?.getOrNull(1)?.toDoubleOrNull() ?: 0.0
    }
    val remainingPct = if (donePct > 0.0 && donePct < 100.0) Math.round((100.0 - donePct) * 10.0) / 10.0 else null

    if (doneSteps.isNotEmpty()) {
        return buildString {
            appendLine("以下の銘柄について、**すでに購入済みのステップは変更せず維持し、残りの「未購入ステップ」だけ**を見直したいです。")
            appendLine("未購入分を少額打診から入る形や、押し目・イベント通過後の買い増し配分に組み替えるための JSON を生成してください。")
            appendLine()
            appendLine("## 対象銘柄")
            appendLine("- 銘柄名: ${scenario.name} (${scenario.symbol}:${scenario.market})")
            appendLine("- 狙い目・投資期間: ${scenario.targetHorizon.ifBlank { "未設定" }}")
            appendLine("- 目標株価: ${scenario.targetPrice.ifBlank { "未設定（最新業績・バリュエーションから2〜3年目標株価とアップサイド%を提案してください）" }}")
            appendLine("- 成長シナリオ: ${scenario.growthScenario.ifBlank { "未設定（2〜3年で何がどう伸びて目標株価に届くかを1〜2文で提案してください）" }}")
            appendLine("- 現在株価: ${scenario.latestPrice?.ifBlank { null } ?: "最新を検索して確認"}")
            if (!scenario.latestVerdictReason.isNullOrBlank()) {
                appendLine("- 直近AI診断: ${scenario.latestVerdictReason}")
            }
            appendLine("- 本日日付: $today")
            appendLine()
            appendLine("## 🔒 購入済みステップ（固定・変更不可 / 合計 ${donePct}%）")
            appendLine("```json")
            appendLine(toJsonArray(doneSteps).toString(2))
            appendLine("```")
            appendLine()
            appendLine("## ✏️ 見直し対象の未購入ステップ（${remainingPct?.let { "残り ${it}%" } ?: "残り枠"}）")
            appendLine("```json")
            appendLine(toJsonArray(pendingSteps).toString(2))
            appendLine("```")
            appendLine()
            appendLine("## 変更したい方針（必要に応じて書き換えてください）")
            appendLine("- 例: 未購入分${remainingPct?.let { "（残り${it}%）" } ?: ""}のうち、まず少額（15%程度）を打診買いに回し、残りをイベント通過後・押し目に配分したい")
            appendLine()
            appendLine("## 出力形式ルール（厳守）")
            appendLine("購入済みステップはアプリ側で自動保持するため、**目標株価 (`targetPrice`)・成長シナリオ (`growthScenario`)・新しく入れ替える「未購入ステップのみ」**を以下の JSON 形式で ```json ... ``` として出力してください：")
            appendLine("```json")
            appendLine("{")
            appendLine("  \"targetPrice\": \"例: $550〜$600 (+30% / 2〜3年)\",")
            appendLine("  \"growthScenario\": \"例: 主力製品の導入加速とリカーリング収益+18%成長でEPS拡大\",")
            appendLine("  \"steps\": [")
            appendLine("    {")
            appendLine("      \"step\": ${doneSteps.size + 1},")
            appendLine("      \"period\": \"例: 2026年12月上旬（少額打診）\",")
            appendLine("      \"notifyDate\": \"$today\",")
            appendLine("      \"ratio\": \"15%\",")
            appendLine("      \"aim\": \"お試し買い圏での少額買い増し\",")
            appendLine("      \"condition\": \"例: 現在値付近または押し目で少額打診\",")
            appendLine("      \"isDone\": false")
            appendLine("    }")
            appendLine("  ]")
            appendLine("}")
            appendLine("```")
        }
    }

    return buildString {
        appendLine("以下の銘柄の「分割購入スケジュール（steps）」を見直したいです。")
        appendLine("少額のお試し打診（例: 15%〜20%）から入るパターンや、押し目・イベント通過後の買い増し配分に変更するため、更新後の JSON を生成してください。")
        appendLine()
        appendLine("## 対象銘柄")
        appendLine("- 銘柄名: ${scenario.name} (${scenario.symbol}:${scenario.market})")
        appendLine("- 狙い目・投資期間: ${scenario.targetHorizon.ifBlank { "未設定" }}")
        appendLine("- 目標株価: ${scenario.targetPrice.ifBlank { "未設定（最新業績・バリュエーションから2〜3年目標株価とアップサイド%を提案してください）" }}")
        appendLine("- 成長シナリオ: ${scenario.growthScenario.ifBlank { "未設定（2〜3年で何がどう伸びて目標株価に届くかを1〜2文で提案してください）" }}")
        appendLine("- 現在株価: ${scenario.latestPrice?.ifBlank { null } ?: "最新を検索して確認"}")
        if (!scenario.latestVerdictReason.isNullOrBlank()) {
            appendLine("- 直近AI診断: ${scenario.latestVerdictReason}")
        }
        appendLine("- 本日日付: $today")
        appendLine()
        appendLine("## 現在の分割購入ステップ")
        appendLine("```json")
        appendLine(toJsonArray(currentSteps).toString(2))
        appendLine("```")
        appendLine()
        appendLine("## 変更したい方針（必要に応じて書き換えてください）")
        appendLine("- 例: 今回はお試し買い圏なので、第1回を「20%（少額打診）」で先頭に追加し、残りを第2回・第3回に配分して合計100%にしたい")
        appendLine()
        appendLine("## 出力形式ルール（厳守）")
        appendLine("最後に必ず以下の JSON 形式（目標株価・成長シナリオ・steps）だけを ```json ... ``` で出力してください（アプリへそのまま貼り付けて取り込みます）：")
        appendLine("```json")
        appendLine("{")
        appendLine("  \"targetPrice\": \"例: $550〜$600 (+30% / 2〜3年)\",")
        appendLine("  \"growthScenario\": \"例: 主力製品の導入加速とリカーリング収益+18%成長でEPS拡大\",")
        appendLine("  \"steps\": [")
        appendLine("    {")
        appendLine("      \"step\": 1,")
        appendLine("      \"period\": \"例: 2026年12月上旬（少額打診）\",")
        appendLine("      \"notifyDate\": \"$today\",")
        appendLine("      \"ratio\": \"20%\",")
        appendLine("      \"aim\": \"お試し買い圏での初回少額エントリー\",")
        appendLine("      \"condition\": \"例: 目標帯付近で指値・少額打診\",")
        appendLine("      \"isDone\": false")
        appendLine("    }")
        appendLine("  ]")
        appendLine("}")
        appendLine("```")
    }
}

@Composable
internal fun StepEditorDialog(
    scenario: StockScenario,
    onSave: (String, String, List<BuyStep>) -> Unit,
    onDismiss: () -> Unit,
) {
    @Suppress("DEPRECATION")
    val clipboard = LocalClipboardManager.current
    var targetPrice by remember(scenario.id) { mutableStateOf(scenario.targetPrice) }
    var growthScenario by remember(scenario.id) { mutableStateOf(scenario.growthScenario) }
    var steps by remember(scenario.id) {
        mutableStateOf(
            scenario.steps.mapIndexed { idx, s -> s.copy(step = idx + 1) }
        )
    }
    var jsonInput by remember { mutableStateOf("") }
    var keepDoneOnImport by remember { mutableStateOf(true) }
    var jsonFeedback by remember { mutableStateOf<String?>(null) }
    var jsonIsError by remember { mutableStateOf(false) }
    var copiedPrompt by remember { mutableStateOf(false) }

    val doneCount = remember(steps) { steps.count { it.isDone } }

    val ratioSum = remember(steps) {
        val nums = steps.mapNotNull { Regex("(\\d+(?:\\.\\d+)?)").find(it.ratio)?.groupValues?.getOrNull(1)?.toDoubleOrNull() }
        if (nums.isEmpty()) null else Math.round(nums.sum() * 10.0) / 10.0
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text("✏️ 分割購入を編集", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                if (ratioSum != null) {
                    Text(
                        text = "比率合計: ${ratioSum}%",
                        fontSize = 11.sp,
                        color = if (ratioSum == 100.0) Color(0xFF15803D) else Color(0xFFD97706),
                    )
                }
            }
        },
        text = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 480.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                // Gemini JSON import card
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFF5F3FF),
                    border = BorderStroke(1.dp, Color(0xFFDDD6FE)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Text(
                            text = "🤖 Gemini でJSONを作って取り込む",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color(0xFF5B21B6),
                        )
                        OutlinedButton(
                            onClick = {
                                val prompt = buildGeminiStepsPrompt(
                                    scenario.copy(targetPrice = targetPrice, growthScenario = growthScenario),
                                    steps,
                                )
                                clipboard.setText(AnnotatedString(prompt))
                                copiedPrompt = true
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                text = if (copiedPrompt) "✅ プロンプトをコピーしました" else "📋 Gemini用プロンプトをコピー",
                                fontSize = 12.sp,
                            )
                        }
                        OutlinedTextField(
                            value = jsonInput,
                            onValueChange = {
                                jsonInput = it
                                jsonFeedback = null
                            },
                            label = { Text("GeminiのJSONを貼り付け", fontSize = 11.sp) },
                            placeholder = { Text("{\"steps\": [...]} または [...]", fontSize = 11.sp) },
                            maxLines = 4,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        if (doneCount > 0) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Checkbox(
                                    checked = keepDoneOnImport,
                                    onCheckedChange = { keepDoneOnImport = it },
                                )
                                Text(
                                    text = "🔒 購入済(${doneCount}件)を維持して未購入分だけ更新",
                                    fontSize = 11.sp,
                                    color = Color(0xFF166534),
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End,
                        ) {
                            Button(
                                onClick = {
                                    parsePlanFromGeminiJson(jsonInput).fold(
                                        onSuccess = { parsed ->
                                            val updatedParts = mutableListOf<String>()
                                            if (!parsed.targetPrice.isNullOrBlank()) {
                                                targetPrice = parsed.targetPrice
                                                updatedParts.add("目標株価")
                                            }
                                            if (!parsed.growthScenario.isNullOrBlank()) {
                                                growthScenario = parsed.growthScenario
                                                updatedParts.add("成長シナリオ")
                                            }
                                            if (parsed.steps.isNotEmpty()) {
                                                val existingDone = steps.filter { it.isDone }
                                                if (keepDoneOnImport && existingDone.isNotEmpty()) {
                                                    val incomingPending = parsed.steps.filter { !it.isDone }
                                                    val nextPending = if (incomingPending.isNotEmpty()) incomingPending else parsed.steps
                                                    steps = (existingDone + nextPending).mapIndexed { i, s -> s.copy(step = i + 1) }
                                                    updatedParts.add("購入済${existingDone.size}件維持＋未購入${nextPending.size}件")
                                                } else {
                                                    steps = parsed.steps
                                                    updatedParts.add("ステップ${parsed.steps.size}件")
                                                }
                                            }
                                            jsonIsError = false
                                            jsonFeedback = "✅ ${updatedParts.joinToString("・")}を反映しました"
                                        },
                                        onFailure = { err ->
                                            jsonIsError = true
                                            jsonFeedback = "⚠️ ${err.message ?: "JSON解析失敗"}"
                                        },
                                    )
                                },
                                enabled = jsonInput.isNotBlank(),
                            ) {
                                Text(
                                    text = if (keepDoneOnImport && doneCount > 0) "未購入分のみ反映" else "JSONを反映",
                                    fontSize = 12.sp,
                                )
                            }
                        }
                        if (jsonFeedback != null) {
                            Text(
                                text = jsonFeedback!!,
                                fontSize = 11.sp,
                                color = if (jsonIsError) MaterialTheme.colorScheme.error else Color(0xFF15803D),
                            )
                        }
                    }
                }

                // Target price & growth scenario card
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFFF0FDF4),
                    border = BorderStroke(1.dp, Color(0xFFBBF7D0)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        OutlinedTextField(
                            value = targetPrice,
                            onValueChange = { targetPrice = it },
                            label = { Text("🎯 目標株価（例: $550〜$600 (+30% / 2〜3年)）", fontSize = 10.sp) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        OutlinedTextField(
                            value = growthScenario,
                            onValueChange = { growthScenario = it },
                            label = { Text("📈 成長シナリオ（2〜3年で何が伸びるか）", fontSize = 10.sp) },
                            maxLines = 3,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }

                // Quick add buttons
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    OutlinedButton(
                        onClick = {
                            val existingDone = steps.filter { it.isDone }
                            val existingPending = steps.filter { !it.isDone }
                            val trial = BuyStep(
                                step = existingDone.size + 1,
                                period = "本日〜今週（少額打診）",
                                notifyDate = todayIsoDate(),
                                ratio = if (existingDone.isNotEmpty()) "15%" else "20%",
                                aim = if (existingDone.isNotEmpty()) "お試し買い圏での少額買い増し" else "お試し買い圏での少額エントリー",
                                condition = scenario.latestPrice?.takeIf { it.isNotBlank() }?.let {
                                    "現在値（$it）付近で少額打診"
                                } ?: "目標帯付近で少額打診",
                                isDone = false,
                            )
                            steps = (existingDone + listOf(trial) + existingPending).mapIndexed { i, s -> s.copy(step = i + 1) }
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(
                            text = if (doneCount > 0) "🌱 未購入先頭に打診" else "🌱 先頭に打診20%",
                            fontSize = 11.sp,
                            maxLines = 1,
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            steps = steps + BuyStep(
                                step = steps.size + 1,
                                period = "",
                                notifyDate = todayIsoDate(),
                                ratio = "20%",
                                aim = "",
                                condition = "",
                                isDone = false,
                            )
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("＋ 末尾に追加", fontSize = 11.sp, maxLines = 1)
                    }
                }

                // Step cards
                steps.forEachIndexed { idx, s ->
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (s.isDone) Color(0xFFF0FDF4) else Color(0xFFF8FAFC),
                        border = BorderStroke(1.dp, if (s.isDone) Color(0xFF86EFAC) else Color(0xFFE2E8F0)),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Column(
                            modifier = Modifier.padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text("第${idx + 1}回", fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                    Spacer(Modifier.width(6.dp))
                                    Checkbox(
                                        checked = s.isDone,
                                        onCheckedChange = { checked ->
                                            steps = steps.mapIndexed { i, item ->
                                                if (i == idx) item.copy(isDone = checked) else item
                                            }
                                        },
                                    )
                                    Text("購入済", fontSize = 11.sp)
                                }
                                if (steps.size > 1) {
                                    TextButton(
                                        onClick = {
                                            steps = steps.filterIndexed { i, _ -> i != idx }
                                                .mapIndexed { i, item -> item.copy(step = i + 1) }
                                        },
                                    ) {
                                        Text("削除", fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
                                    }
                                }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = s.ratio,
                                    onValueChange = { v ->
                                        steps = steps.mapIndexed { i, item -> if (i == idx) item.copy(ratio = v) else item }
                                    },
                                    label = { Text("比率", fontSize = 10.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(0.4f),
                                )
                                OutlinedTextField(
                                    value = s.notifyDate,
                                    onValueChange = { v ->
                                        steps = steps.mapIndexed { i, item -> if (i == idx) item.copy(notifyDate = v) else item }
                                    },
                                    label = { Text("通知日(YYYY-MM-DD)", fontSize = 10.sp) },
                                    singleLine = true,
                                    modifier = Modifier.weight(0.6f),
                                )
                            }
                            OutlinedTextField(
                                value = s.period,
                                onValueChange = { v ->
                                    steps = steps.mapIndexed { i, item -> if (i == idx) item.copy(period = v) else item }
                                },
                                label = { Text("時期", fontSize = 10.sp) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = s.aim,
                                onValueChange = { v ->
                                    steps = steps.mapIndexed { i, item -> if (i == idx) item.copy(aim = v) else item }
                                },
                                label = { Text("狙い", fontSize = 10.sp) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = s.condition,
                                onValueChange = { v ->
                                    steps = steps.mapIndexed { i, item -> if (i == idx) item.copy(condition = v) else item }
                                },
                                label = { Text("条件", fontSize = 10.sp) },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }
                Spacer(Modifier.height(4.dp))
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (steps.isNotEmpty()) {
                        val normalized = steps.mapIndexed { i, s ->
                            s.copy(
                                step = i + 1,
                                period = s.period.trim(),
                                notifyDate = s.notifyDate.trim(),
                                ratio = s.ratio.trim().ifEmpty { "-" },
                                aim = s.aim.trim(),
                                condition = s.condition.trim(),
                            )
                        }
                        onSave(targetPrice.trim(), growthScenario.trim(), normalized)
                        onDismiss()
                    }
                },
                enabled = steps.isNotEmpty(),
            ) {
                Text("保存")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("キャンセル")
            }
        },
    )
}
