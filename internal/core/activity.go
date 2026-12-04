package core

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/linyu19872008/rocky-mem/internal/store"
)

// ActivityResult is the append-only audit trail, newest first. It is the
// observation surface for the web UI: which agent, which project, which query,
// which write. It is deliberately raw provenance, not a productivity score.
//
// Total counts every row matching the filters, so a client can tell a complete
// page from a truncated window instead of silently losing history.
type ActivityResult struct {
	Items      []store.AuditRow `json:"items"`
	Total      int              `json:"total"`
	Truncated  bool             `json:"truncated"`
	NextCursor string           `json:"next_cursor,omitempty"`
}

// ActivityInput filters the replay surface. Zero values mean "not filtered";
// Since defaults to the last 24 hours and Limit to 200 (max 1000).
type ActivityInput struct {
	Since, Until          int64
	Action, Agent         string
	Agents                []string
	Surfaces              []string
	TargetType, TargetUID string
	Q                     string
	BeforeTS, BeforeID    int64
	Limit                 int
	ExcludeWebViews       bool
}

// ActivityQuery returns audit rows newest first with server-side filtering,
// keyset pagination and the total matching count.
func (s *Service) ActivityQuery(ctx context.Context, in ActivityInput) (*ActivityResult, error) {
	since := in.Since
	if since <= 0 {
		since = time.Now().Add(-24 * time.Hour).Unix()
	}
	limit := in.Limit
	if limit <= 0 {
		limit = 200
	}
	if limit > 1000 {
		limit = 1000
	}

	rows, total, err := s.Store.ListAuditQuery(ctx, store.AuditQuery{
		Since:           since,
		Until:           in.Until,
		Action:          strings.TrimSpace(in.Action),
		Agent:           strings.TrimSpace(in.Agent),
		Agents:          in.Agents,
		Surfaces:        in.Surfaces,
		TargetType:      strings.TrimSpace(in.TargetType),
		TargetUID:       strings.TrimSpace(in.TargetUID),
		Q:               strings.TrimSpace(in.Q),
		BeforeTS:        in.BeforeTS,
		BeforeID:        in.BeforeID,
		ExcludeWebViews: in.ExcludeWebViews,
		// Fetch one extra row to distinguish "exactly full last page" from
		// "there is another page". Comparing total to len(rows) cannot tell
		// those apart once earlier pages have consumed part of total.
		Limit: limit + 1,
	})
	if err != nil {
		return nil, err
	}

	hasMore := len(rows) > limit
	if hasMore {
		rows = rows[:limit]
	}
	out := &ActivityResult{Items: rows, Total: total}
	if hasMore {
		out.Truncated = true
		last := rows[len(rows)-1]
		out.NextCursor = FormatActivityCursor(last.TS, last.ID)
	}
	return out, nil
}

// Activity returns audit rows since the given Unix time. A zero or negative
// since defaults to the last 24 hours; limit is clamped to [1, 1000]. It is the
// compatibility wrapper around ActivityQuery for callers that only need the
// items.
func (s *Service) Activity(ctx context.Context, since int64, limit int) (*ActivityResult, error) {
	return s.ActivityQuery(ctx, ActivityInput{Since: since, Limit: limit})
}

// FormatActivityCursor renders a keyset cursor as "<ts>:<id>".
func FormatActivityCursor(ts, id int64) string {
	return strconv.FormatInt(ts, 10) + ":" + strconv.FormatInt(id, 10)
}

// ParseActivityCursor splits a "<ts>:<id>" keyset cursor.
func ParseActivityCursor(v string) (ts, id int64, err error) {
	head, tail, ok := strings.Cut(strings.TrimSpace(v), ":")
	if !ok {
		return 0, 0, fmt.Errorf("cursor must be <ts>:<id>")
	}
	ts, err = strconv.ParseInt(head, 10, 64)
	if err != nil || ts <= 0 {
		return 0, 0, fmt.Errorf("cursor ts must be a positive integer")
	}
	id, err = strconv.ParseInt(tail, 10, 64)
	if err != nil || id <= 0 {
		return 0, 0, fmt.Errorf("cursor id must be a positive integer")
	}
	return ts, id, nil
}
