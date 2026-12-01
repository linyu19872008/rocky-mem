package core

import (
	"context"
	"slices"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/store"
)

// ActivityResult is the append-only audit trail, newest first. It is the
// observation surface for the web UI: which agent, which project, which query,
// which write. It is deliberately raw provenance, not a productivity score.
type ActivityResult struct {
	Items []store.AuditRow `json:"items"`
}

// Activity returns audit rows since the given Unix time. A zero or negative
// since defaults to the last 24 hours; limit is clamped to [1, 1000].
func (s *Service) Activity(ctx context.Context, since int64, limit int) (*ActivityResult, error) {
	if since <= 0 {
		since = time.Now().Add(-24 * time.Hour).Unix()
	}
	if limit <= 0 {
		limit = 200
	}
	if limit > 1000 {
		limit = 1000
	}
	// ListAudit returns ascending rows; fetch the window, reverse to newest
	// first, then apply the caller's limit. Passing limit into the SQL query
	// would return the *oldest* N and make ?limit=N misleading.
	rows, err := s.Store.ListAudit(ctx, since, 10000)
	if err != nil {
		return nil, err
	}
	slices.Reverse(rows)
	if len(rows) > limit {
		rows = rows[:limit]
	}
	return &ActivityResult{Items: rows}, nil
}
