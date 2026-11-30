export interface OverviewMetric {
  label: string;
  value: string;
  trend: string;
}

export interface OverviewSector {
  sector: string;
  rating: string;
  tone: 'strong' | 'positive' | 'neutral' | 'caution';
}

export interface OverviewReview {
  symbol: string;
  outcome: string;
}

export interface ReportOverview {
  stance: string | null;
  metrics: OverviewMetric[];
  sectors: OverviewSector[];
  highlights: string[];
  reviews: OverviewReview[];
}

function stripMd(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifySectorTone(rating: string): OverviewSector['tone'] {
  if (/最有力|強気|オーバーウェイト/.test(rating)) {
    return /最有力/.test(rating) ? 'strong' : 'positive';
  }
  if (/有望|追い風/.test(rating)) return 'positive';
  if (/回避|アンダーウェイト|逆風|警戒|弱気/.test(rating)) return 'caution';
  return 'neutral';
}

function parseMarkdownTableRows(lines: string[], startIdx: number): { headers: string[]; rows: string[][]; nextIdx: number } {
  const headers = lines[startIdx]
    .split('|')
    .slice(1, -1)
    .map((c) => stripMd(c));
  let idx = startIdx + 1;
  // Skip separator row |---|---|
  if (idx < lines.length && /^\s*\|[\s:-]+\|/.test(lines[idx])) {
    idx++;
  }
  const rows: string[][] = [];
  while (idx < lines.length && lines[idx].trim().startsWith('|')) {
    const cells = lines[idx]
      .split('|')
      .slice(1, -1)
      .map((c) => stripMd(c));
    if (cells.length >= 2) {
      rows.push(cells);
    }
    idx++;
  }
  return { headers, rows, nextIdx: idx };
}

/** Extract high-level market stance, key indices, sector ratings, and highlights from report markdown. */
export function parseReportOverview(content: string): ReportOverview {
  if (!content) {
    return { stance: null, metrics: [], sectors: [], highlights: [], reviews: [] };
  }

  const lines = content.split(/\r?\n/);
  let stance: string | null = null;
  const metrics: OverviewMetric[] = [];
  const sectors: OverviewSector[] = [];
  const highlights: string[] = [];
  const reviews: OverviewReview[] = [];

  let currentSection: 'summary' | 'other' = 'other';

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();

    // Detect headings
    if (/^#{2,4}\s+/.test(trimmed)) {
      if (/地合いサマリー|景気局面判定|マーケット地合い/.test(trimmed)) {
        currentSection = 'summary';
      } else {
        currentSection = 'other';
      }
      continue;
    }

    // Parse markdown tables
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\s*\|[\s:-]+\|/.test(lines[i + 1])) {
      const { headers, rows, nextIdx } = parseMarkdownTableRows(lines, i);
      const firstHeader = headers[0] || '';
      const secondHeader = headers[1] || '';

      if (/指標/.test(firstHeader) && /水準/.test(secondHeader) && metrics.length === 0) {
        for (const r of rows.slice(0, 8)) {
          metrics.push({
            label: r[0].replace(/（.*?）/g, '').trim(),
            value: r[1] || '',
            trend: r[2] || '',
          });
        }
      } else if (/セクター/.test(firstHeader) && /評価/.test(secondHeader) && sectors.length === 0) {
        for (const r of rows) {
          sectors.push({
            sector: r[0],
            rating: r[1] || '',
            tone: classifySectorTone(r[1] || ''),
          });
        }
      } else if (/銘柄/.test(firstHeader) && /過去の判定|振り返り/.test(headers.join(' ')) && reviews.length === 0) {
        for (const r of rows) {
          const outcomeCell = r[3] || r[2] || '';
          const shortOutcome = outcomeCell.split(/[：:]/)[0].trim();
          reviews.push({
            symbol: r[0].replace(/（.*?）/g, '').trim(),
            outcome: shortOutcome || outcomeCell.slice(0, 18),
          });
        }
      }

      i = nextIdx - 1;
      continue;
    }

    // Detect bullet lines for stance or summary highlights
    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      const clean = stripMd(bulletMatch[1]);
      if (!stance && /(?:マクロ局面判定|地合い判定)/.test(clean)) {
        stance = clean.replace(/[：:]\s*$/, '');
        continue;
      }
      if (currentSection === 'summary' && highlights.length < 4 && clean.length > 8) {
        // Ignore sub-header duplicate like "米国: ..." if already too long? Keep concise.
        highlights.push(clean);
      }
    }
  }

  // Fallback stance from first highlight if explicit stance wasn't tagged
  if (!stance && highlights.length > 0 && /全体|局面|リスクオン|リスクオフ|警戒/.test(highlights[0])) {
    stance = highlights[0];
  }

  return { stance, metrics, sectors, highlights, reviews };
}
