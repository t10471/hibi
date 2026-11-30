package com.example.hibi.feature.stock

enum class SectorTone {
    STRONG,
    POSITIVE,
    NEUTRAL,
    CAUTION,
}

data class OverviewMetric(
    val label: String,
    val value: String,
    val trend: String,
)

data class OverviewSector(
    val sector: String,
    val rating: String,
    val tone: SectorTone,
)

data class OverviewReview(
    val symbol: String,
    val outcome: String,
)

data class ReportOverview(
    val stance: String?,
    val metrics: List<OverviewMetric>,
    val sectors: List<OverviewSector>,
    val highlights: List<String>,
    val reviews: List<OverviewReview>,
) {
    val isEmpty: Boolean
        get() = stance.isNullOrBlank() &&
            metrics.isEmpty() &&
            sectors.isEmpty() &&
            highlights.isEmpty() &&
            reviews.isEmpty()
}

private val BOLD_REGEX = Regex("\\*\\*(.*?)\\*\\*")
private val CODE_REGEX = Regex("`([^`]+)`")
private val MULTI_SPACE_REGEX = Regex("\\s+")
private val HEADING_REGEX = Regex("^#{2,4}\\s+")
private val SEPARATOR_ROW_REGEX = Regex("^\\s*\\|[\\s:-]+\\|")
private val BULLET_REGEX = Regex("^[-*]\\s+(.+)$")
private val PAREN_SUFFIX_REGEX = Regex("（.*?）")
private val TRAILING_COLON_REGEX = Regex("[：:]\\s*$")

private fun stripMd(text: String): String =
    text.replace(BOLD_REGEX, "$1")
        .replace(CODE_REGEX, "$1")
        .replace(MULTI_SPACE_REGEX, " ")
        .trim()

private fun classifySectorTone(rating: String): SectorTone {
    return when {
        rating.contains("最有力") -> SectorTone.STRONG
        rating.contains("強気") ||
            rating.contains("オーバーウェイト") ||
            rating.contains("有望") ||
            rating.contains("追い風") -> SectorTone.POSITIVE
        rating.contains("回避") ||
            rating.contains("アンダーウェイト") ||
            rating.contains("逆風") ||
            rating.contains("警戒") ||
            rating.contains("弱気") -> SectorTone.CAUTION
        else -> SectorTone.NEUTRAL
    }
}

private data class ParsedTable(
    val headers: List<String>,
    val rows: List<List<String>>,
    val nextIdx: Int,
)

private fun parseMarkdownTableRows(lines: List<String>, startIdx: Int): ParsedTable {
    val headers = lines[startIdx].split('|').drop(1).dropLast(1).map { stripMd(it) }
    var idx = startIdx + 1
    if (idx < lines.size && SEPARATOR_ROW_REGEX.containsMatchIn(lines[idx])) {
        idx++
    }
    val rows = mutableListOf<List<String>>()
    while (idx < lines.size && lines[idx].trim().startsWith("|")) {
        val cells = lines[idx].split('|').drop(1).dropLast(1).map { stripMd(it) }
        if (cells.size >= 2) {
            rows.add(cells)
        }
        idx++
    }
    return ParsedTable(headers = headers, rows = rows, nextIdx = idx)
}

fun parseReportOverview(content: String): ReportOverview {
    if (content.isBlank()) {
        return ReportOverview(null, emptyList(), emptyList(), emptyList(), emptyList())
    }

    val lines = content.lines()
    var stance: String? = null
    val metrics = mutableListOf<OverviewMetric>()
    val sectors = mutableListOf<OverviewSector>()
    val highlights = mutableListOf<String>()
    val reviews = mutableListOf<OverviewReview>()

    var inSummarySection = false
    var i = 0
    while (i < lines.size) {
        val trimmed = lines[i].trim()

        if (HEADING_REGEX.containsMatchIn(trimmed)) {
            inSummarySection = trimmed.contains("地合いサマリー") ||
                trimmed.contains("景気局面判定") ||
                trimmed.contains("マーケット地合い")
            i++
            continue
        }

        if (trimmed.startsWith("|") && i + 1 < lines.size && SEPARATOR_ROW_REGEX.containsMatchIn(lines[i + 1])) {
            val table = parseMarkdownTableRows(lines, i)
            val firstHeader = table.headers.getOrElse(0) { "" }
            val secondHeader = table.headers.getOrElse(1) { "" }
            val joinedHeaders = table.headers.joinToString(" ")

            when {
                firstHeader.contains("指標") && secondHeader.contains("水準") && metrics.isEmpty() -> {
                    table.rows.take(8).forEach { r ->
                        metrics.add(
                            OverviewMetric(
                                label = r.getOrElse(0) { "" }.replace(PAREN_SUFFIX_REGEX, "").trim(),
                                value = r.getOrElse(1) { "" },
                                trend = r.getOrElse(2) { "" },
                            ),
                        )
                    }
                }
                firstHeader.contains("セクター") && secondHeader.contains("評価") && sectors.isEmpty() -> {
                    table.rows.forEach { r ->
                        val rating = r.getOrElse(1) { "" }
                        sectors.add(
                            OverviewSector(
                                sector = r.getOrElse(0) { "" },
                                rating = rating,
                                tone = classifySectorTone(rating),
                            ),
                        )
                    }
                }
                firstHeader.contains("銘柄") &&
                    (joinedHeaders.contains("過去の判定") || joinedHeaders.contains("振り返り")) &&
                    reviews.isEmpty() -> {
                    table.rows.forEach { r ->
                        val outcomeCell = r.getOrNull(3) ?: r.getOrNull(2) ?: ""
                        val shortOutcome = outcomeCell.split('：', ':').firstOrNull()?.trim().orEmpty()
                        reviews.add(
                            OverviewReview(
                                symbol = r.getOrElse(0) { "" }.replace(PAREN_SUFFIX_REGEX, "").trim(),
                                outcome = shortOutcome.ifBlank { outcomeCell.take(18) },
                            ),
                        )
                    }
                }
            }
            i = table.nextIdx
            continue
        }

        val bullet = BULLET_REGEX.matchEntire(trimmed)
        if (bullet != null) {
            val clean = stripMd(bullet.groupValues[1])
            if (stance == null && (clean.contains("マクロ局面判定") || clean.contains("地合い判定"))) {
                stance = clean.replace(TRAILING_COLON_REGEX, "")
                i++
                continue
            }
            if (inSummarySection && highlights.size < 4 && clean.length > 8) {
                highlights.add(clean)
            }
        }
        i++
    }

    if (stance == null && highlights.isNotEmpty()) {
        val first = highlights[0]
        if (first.contains("全体") || first.contains("局面") || first.contains("リスクオン") ||
            first.contains("リスクオフ") || first.contains("警戒")
        ) {
            stance = first
        }
    }

    return ReportOverview(
        stance = stance,
        metrics = metrics,
        sectors = sectors,
        highlights = highlights,
        reviews = reviews,
    )
}
