package core

import (
	"context"
	"sort"
	"strings"
	"time"
)

// GapQuery is one search phrase that returned no memory or experience. It is
// the actionable side of observability: a zero-hit query is either a missing
// lesson or a wording the index cannot match.
type GapQuery struct {
	Query    string `json:"query"`
	Count    int    `json:"count"`
	LastSeen int64  `json:"last_seen"`
}

type GapsResult struct {
	Since int64      `json:"since"`
	Items []GapQuery `json:"items"`
}

// Gaps groups search_miss audit rows. The Search path writes a dedicated
// search_miss row (instead of overloading mem_search detail), so adoption
// metrics and the gap list stay independent.
func (s *Service) Gaps(ctx context.Context, since int64, limit int) (*GapsResult, error) {
	if since <= 0 {
		since = time.Now().Add(-7 * 24 * time.Hour).Unix()
	}
	if limit <= 0 {
		limit = 50
	}
	if limit > 500 {
		limit = 500
	}
	rows, err := s.Store.ListAudit(ctx, since, 10000)
	if err != nil {
		return nil, err
	}
	byQuery := map[string]*GapQuery{}
	for _, row := range rows {
		const prefix = "search_miss:"
		if !strings.HasPrefix(row.Detail, prefix) {
			continue
		}
		q := strings.TrimSpace(strings.TrimPrefix(row.Detail, prefix))
		if q == "" {
			continue
		}
		g, ok := byQuery[q]
		if !ok {
			g = &GapQuery{Query: q}
			byQuery[q] = g
		}
		g.Count++
		if row.TS > g.LastSeen {
			g.LastSeen = row.TS
		}
	}
	items := make([]GapQuery, 0, len(byQuery))
	for _, g := range byQuery {
		items = append(items, *g)
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Count != items[j].Count {
			return items[i].Count > items[j].Count
		}
		return items[i].LastSeen > items[j].LastSeen
	})
	if len(items) > limit {
		items = items[:limit]
	}
	return &GapsResult{Since: since, Items: items}, nil
}
