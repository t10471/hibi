package com.example.hibi.data

import com.google.firebase.firestore.DocumentSnapshot

/** Shared Firestore mapping and local-state merge logic for [StockScenario]. */
object StockScenarioMapper {

    fun fromDocument(doc: DocumentSnapshot): StockScenario? = runCatching {
        val data = doc.data ?: return null
        val symbol = data["symbol"] as? String ?: ""
        val market = data["market"] as? String ?: "TYO"
        val name = data["name"] as? String ?: ""
        val targetHorizon = data["targetHorizon"] as? String ?: ""
        val targetPrice = data["targetPrice"] as? String ?: ""
        val growthScenario = data["growthScenario"] as? String ?: ""
        val summary = data["summary"] as? String ?: ""
        val geminiShareUrl = data["geminiShareUrl"] as? String
        val fullText = data["fullText"] as? String ?: ""
        val createdAt = data["createdAt"] as? String ?: ""
        val status = data["status"] as? String ?: ""
        val holdingQuantity = data["holdingQuantity"] as? String ?: ""
        val averageCost = data["averageCost"] as? String ?: ""
        val holdingNote = data["holdingNote"] as? String ?: ""

        val rawSteps = data["steps"] as? List<*> ?: emptyList<Any>()
        val steps = rawSteps.mapNotNull { entry ->
            val s = entry as? Map<*, *> ?: return@mapNotNull null
            BuyStep(
                step = (s["step"] as? Number)?.toInt() ?: 1,
                period = s["period"] as? String ?: "",
                notifyDate = s["notifyDate"] as? String ?: "",
                ratio = s["ratio"] as? String ?: "",
                aim = s["aim"] as? String ?: "",
                condition = s["condition"] as? String ?: "",
                isNotified = s["isNotified"] as? Boolean ?: false,
                isDone = s["isDone"] as? Boolean ?: false,
                doneAt = s["doneAt"] as? String,
            )
        }

        StockScenario(
            id = doc.id,
            symbol = symbol,
            market = market,
            name = name,
            status = status,
            holdingQuantity = holdingQuantity,
            averageCost = averageCost,
            holdingNote = holdingNote,
            targetHorizon = targetHorizon,
            targetPrice = targetPrice,
            growthScenario = growthScenario,
            summary = summary,
            geminiShareUrl = geminiShareUrl,
            steps = steps,
            fullText = fullText,
            latestVerdict = data["latestVerdict"] as? String,
            latestVerdictReason = data["latestVerdictReason"] as? String,
            latestPrice = data["latestPrice"] as? String,
            latestGates = parseSimpleGates(data["latestGates"]),
            latestPriceZone = data["latestPriceZone"] as? String,
            latestPriceDiffPct = (data["latestPriceDiffPct"] as? Number)?.toDouble(),
            latestTargetBuyUpper = data["latestTargetBuyUpper"] as? String,
            latestTechnicalSignals = parseTechnicalSignals(data["latestTechnicalSignals"]),
            latestActionSuggestion = data["latestActionSuggestion"] as? String,
            latestScheduleEarly = data["latestScheduleEarly"] as? Boolean ?: false,
            latestNextStepNotifyDate = data["latestNextStepNotifyDate"] as? String,
            latestRecentBuyCooldown = data["latestRecentBuyCooldown"] as? Boolean ?: false,
            latestLastBuyDate = data["latestLastBuyDate"] as? String,
            latestDaysSinceLastBuy = (data["latestDaysSinceLastBuy"] as? Number)?.toInt(),
            latestScore = (data["latestScore"] as? Number)?.toInt(),
            latestScoreBreakdown = parseScoreBreakdown(data["latestScoreBreakdown"]),
            latestGateBlocked = data["latestGateBlocked"] as? Boolean ?: false,
            latestGateReasons = (data["latestGateReasons"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
            latestEntryTier = data["latestEntryTier"] as? String,
            latestFearBypass = data["latestFearBypass"] as? Boolean ?: false,
            latestFearBypassReason = data["latestFearBypassReason"] as? String,
            latestCheckedAt = data["latestCheckedAt"] as? String,
            realtimeAnalyses = parseRealtimeAnalyses(data["realtimeAnalyses"]),
            createdAt = createdAt,
        )
    }.getOrNull()

    fun parseTechnicalSignals(raw: Any?): List<TechnicalSignal> {
        val list = raw as? List<*> ?: return emptyList()
        return list.mapNotNull { entry ->
            val m = entry as? Map<*, *> ?: return@mapNotNull null
            val name = (m["name"] as? String)?.trim().orEmpty()
            if (name.isEmpty()) return@mapNotNull null
            TechnicalSignal(
                name = name,
                kind = (m["kind"] as? String)?.uppercase()?.trim().orEmpty().ifEmpty { "NEUTRAL" },
                category = (m["category"] as? String)?.uppercase()?.trim().orEmpty(),
            )
        }
    }

    fun parseRealtimeAnalyses(raw: Any?): List<RealtimeAnalysisEntry> {
        val list = raw as? List<*> ?: return emptyList()
        return list.mapNotNull { entry ->
            val m = entry as? Map<*, *> ?: return@mapNotNull null
            val verdict = (m["verdict"] as? String)?.trim().orEmpty()
            if (verdict.isEmpty()) return@mapNotNull null
            RealtimeAnalysisEntry(
                id = m["id"] as? String ?: "",
                analyzedAt = m["analyzedAt"] as? String ?: "",
                analyzedAtLabel = m["analyzedAtLabel"] as? String ?: "",
                requestedAt = m["requestedAt"] as? String ?: "",
                verdict = verdict,
                oneLiner = m["oneLiner"] as? String ?: "",
                currentPrice = m["currentPrice"] as? String ?: "",
                targetBuyUpper = m["targetBuyUpper"] as? String,
                priceDiffPct = (m["priceDiffPct"] as? Number)?.toDouble(),
                priceZone = m["priceZone"] as? String,
                gates = parseSimpleGates(m["gates"]),
                gateBlocked = m["gateBlocked"] as? Boolean ?: false,
                gateReasons = (m["gateReasons"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
                entryTier = m["entryTier"] as? String,
                fearBypass = m["fearBypass"] as? Boolean ?: false,
                fearBypassReason = m["fearBypassReason"] as? String,
                technicalSignals = parseTechnicalSignals(m["technicalSignals"]),
                actionSuggestion = m["actionSuggestion"] as? String,
                scheduleEarly = m["scheduleEarly"] as? Boolean ?: false,
                nextStepNotifyDate = m["nextStepNotifyDate"] as? String,
                recentBuyCooldown = m["recentBuyCooldown"] as? Boolean ?: false,
                lastBuyDate = m["lastBuyDate"] as? String,
                daysSinceLastBuy = (m["daysSinceLastBuy"] as? Number)?.toInt(),
                model = m["model"] as? String ?: "",
            )
        }
    }

    fun parseSimpleGates(raw: Any?): SimpleGates? {
        val m = raw as? Map<*, *> ?: return null
        val gates = SimpleGates(
            premise = (m["premise"] as? String)?.uppercase(),
            event = (m["event"] as? String)?.uppercase(),
            knife = (m["knife"] as? String)?.uppercase(),
        )
        return if (gates.premise != null || gates.event != null || gates.knife != null) gates else null
    }

    fun parseScoreBreakdown(raw: Any?): ScoreBreakdown? {
        val m = raw as? Map<*, *> ?: return null
        val breakdown = ScoreBreakdown(
            price = (m["price"] as? Number)?.toInt(),
            timing = (m["timing"] as? Number)?.toInt(),
            technical = (m["technical"] as? Number)?.toInt(),
            event = (m["event"] as? Number)?.toInt(),
            fundamental = (m["fundamental"] as? Number)?.toInt(),
        )
        return if (
            listOf(
                breakdown.price,
                breakdown.timing,
                breakdown.technical,
                breakdown.event,
                breakdown.fundamental,
            ).any { it != null }
        ) {
            breakdown
        } else {
            null
        }
    }

    /**
     * Merges Firestore scenarios with local persisted [isDone] and [isNotified] flags,
     * since the Android app reads scenarios anonymously and stores notification/done flags locally.
     */
    fun mergeWithLocal(
        remoteList: List<StockScenario>,
        localList: List<StockScenario>,
    ): List<StockScenario> {
        val localMap = localList.associateBy { it.id }
        return remoteList.map { remote ->
            val local = localMap[remote.id] ?: return@map remote
            val localStepMap = local.steps.associateBy { it.step }
            val mergedSteps = remote.steps.map { s ->
                val localStep = localStepMap[s.step]
                if (localStep != null) {
                    s.copy(
                        isDone = s.isDone,
                        isNotified = localStep.isNotified || s.isNotified,
                    )
                } else {
                    s
                }
            }
            remote.copy(steps = mergedSteps)
        }
    }
}
